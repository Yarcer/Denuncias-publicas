import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  Prisma,
  ReportPriority,
  ReportStatus,
  ReportType,
  Role,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateReportDto, UpdateReportDto } from './dto/report.dto';
import {
  AssignReportDto,
  ManageReportDto,
  RejectionReason,
} from './dto/manage-report.dto';
import { determineReportPriority } from './report-priority';
import { IpAbuseProtectionService } from '../common/services/ip-abuse-protection.service';
import { EvidenceStorageService } from './evidence-storage.service';
import { CreateCommentDto } from './dto/comment.dto';
import { getImageMimeType } from './image-validation';

type UploadedImage = {
  buffer: Buffer;
  mimetype: string;
  size: number;
};
type AuthenticatedUser = { sub: string; role: string };
const managementRoles = ['FUNCIONARIO', 'FUNCIONARIO_ADMINISTRADOR'];
const terminalStatuses: ReportStatus[] = [
  ReportStatus.RESUELTO,
  ReportStatus.RECHAZADO,
  ReportStatus.CERRADO,
];
const publicMapCategoryNames = ['Infraestructura', 'Limpieza', 'Saneamiento'];
const publicMapSubcategories = [
  'Baches o calles en mal estado',
  'Semáforos dañados o fuera de funcionamiento',
  'Señalización dañada o faltante',
  'Luminarias públicas dañadas',
  'Alcantarillas tapadas o dañadas',
  'Acumulación excesiva de basura',
  'Contenedores llenos o dañados',
  'Contenedores faltantes',
  'Presencia de escombros',
  'Pérdidas de agua en vía pública',
  'Falta de agua o baja presión',
  'Problemas con la calidad del agua',
];
const publicMapGridSizeDegrees = 0.02;
const maxPublicMapZones = 300;
export const rejectionReasonLabels: Record<RejectionReason, string> = {
  [RejectionReason.DUPLICATE]: 'Reporte duplicado',
  [RejectionReason.INSUFFICIENT_INFORMATION]: 'Información insuficiente',
  [RejectionReason.ISSUE_NOT_FOUND]: 'No se encontró el problema',
};

function isPublicMapCategory(name?: string | null) {
  return publicMapCategoryNames.includes(name?.trim() ?? '');
}

function publicMapGridCenter(cell: number) {
  return Number(((cell + 0.5) * publicMapGridSizeDegrees).toFixed(2));
}

const archivedReportRetentionMs = 90 * 24 * 60 * 60 * 1000;
const reportCreationLimit = 5;
const reportCreationWindowMs = 60 * 60 * 1000;
const sharedReportOrganizations: {
  type: ReportType;
  names: readonly string[];
}[] = [
  { type: ReportType.URBANO, names: ['Municipalidad Demo', 'Intendencia'] },
  { type: ReportType.POLICIAL, names: ['policia demo', 'Policía Municipal'] },
];
const reportOrganizationOverrides = [
  {
    type: ReportType.URBANO,
    categoryName: 'Convivencia',
    organizationName: 'Policía Municipal',
    sharedOrganizationNames: ['Municipalidad Demo'],
  },
  {
    type: ReportType.URBANO,
    categoryName: 'Saneamiento',
    organizationName: 'OSE',
    sharedOrganizationNames: [],
  },
];

function normalizeOrganizationName(name: string) {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLocaleLowerCase('es-UY');
}

@Injectable()
export class DenunciasService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    private readonly ipAbuseProtection?: IpAbuseProtectionService,
    @Optional()
    private readonly evidenceStorage?: EvidenceStorageService,
  ) {}

  private readonly organizations: Record<CreateReportDto['type'], string> = {
    URBANO: 'Municipalidad Demo',
    BOMBEROS: 'bombero demo',
    POLICIAL: 'policia demo',
  };

  async findAll(user: AuthenticatedUser, status?: string) {
    if (
      user.role === Role.SUPERADMINISTRADOR ||
      (user.role !== Role.CIUDADANO && !managementRoles.includes(user.role))
    ) {
      throw new ForbiddenException(
        'No tienes permisos para consultar denuncias',
      );
    }

    const actor = managementRoles.includes(user.role)
      ? await this.getManagementEntity(user)
      : null;
    const sharedOrganizationWhere = actor
      ? this.sharedOrganizationFilters(actor.entityName)
      : [];
    const where: Prisma.ReportWhereInput = {
      ...(user.role === 'CIUDADANO' ? { reporterId: user.sub } : {}),
      ...(actor
        ? {
            OR: [
              { entityName: actor.entityName },
              { entityName: null },
              ...sharedOrganizationWhere,
              ...this.reportOrganizationFilters(actor.entityName),
            ],
          }
        : {}),
      ...(status ? { status: status as never } : {}),
    };
    const items = await this.prisma.report.findMany({
      where,
      include: {
        category: true,
        ...(user.role === Role.CIUDADANO
          ? {
              history: {
                where: { toStatus: ReportStatus.RECHAZADO },
                select: { comment: true },
                orderBy: { createdAt: 'desc' as const },
                take: 1,
              },
              comments: {
                where: { isInternal: false },
                include: {
                  user: {
                    select: { firstName: true, lastName: true, email: true },
                  },
                },
                orderBy: { createdAt: 'asc' as const },
              },
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
    });

    const visibleItems =
      user.role === Role.CIUDADANO
        ? items.map((item) => {
            const { history, ...report } = item;

            return this.withoutPriority({
              ...report,
              rejectionReason: history?.[0]?.comment ?? null,
            });
          })
        : items;

    return {
      items: visibleItems,
      count: items.length,
      filters: { status: status ?? 'all' },
    };
  }

  async findPublicMap(category?: string, subcategory?: string) {
    if (category && !publicMapCategoryNames.includes(category)) {
      throw new BadRequestException(
        'La categoría no está disponible en el mapa',
      );
    }
    if (subcategory && !publicMapSubcategories.includes(subcategory)) {
      throw new BadRequestException(
        'La subcategoría no está disponible en el mapa',
      );
    }
    const [zones, resolvedCount, totalCount, inProgressCount] =
      await Promise.all([
        this.prisma.$queryRaw<
          Array<{ latitudeCell: number; longitudeCell: number; count: number }>
        >(Prisma.sql`
        SELECT
          FLOOR(report."latitude" / ${publicMapGridSizeDegrees})::int AS "latitudeCell",
          FLOOR(report."longitude" / ${publicMapGridSizeDegrees})::int AS "longitudeCell",
          COUNT(*)::int AS "count"
        FROM "Report" AS report
        INNER JOIN "Category" AS category ON category."id" = report."categoryId"
        WHERE report."status" = ${ReportStatus.EN_PROCESO}
          AND report."archivedAt" IS NULL
          AND report."publicMapConsent" = true
          AND category."name" IN (${Prisma.join(publicMapCategoryNames)})
          AND report."title" IN (${Prisma.join(publicMapSubcategories)})
          ${category ? Prisma.sql`AND category."name" = ${category}` : Prisma.empty}
          ${subcategory ? Prisma.sql`AND report."title" = ${subcategory}` : Prisma.empty}
        GROUP BY "latitudeCell", "longitudeCell"
        HAVING COUNT(*) >= 1
        ORDER BY "count" DESC
        LIMIT ${maxPublicMapZones}
      `),
        this.prisma.report.count({
          where: { status: ReportStatus.RESUELTO },
        }),
        this.prisma.report.count(),
        this.prisma.report.count({
          where: {
            status: {
              in: [
                ReportStatus.PENDIENTE,
                ReportStatus.EN_REVISION,
                ReportStatus.ASIGNADO,
                ReportStatus.EN_PROCESO,
              ],
            },
            archivedAt: null,
          },
        }),
      ]);

    return {
      items: zones.map((zone) => ({
        latitude: publicMapGridCenter(zone.latitudeCell),
        longitude: publicMapGridCenter(zone.longitudeCell),
        count: zone.count,
      })),
      resolvedCount,
      totalCount,
      inProgressCount,
      categories: publicMapCategoryNames,
      subcategories: publicMapSubcategories,
    };
  }

  async findOne(id: string, user: AuthenticatedUser) {
    const report = await this.prisma.report.findUnique({
      where: { id },
      include: {
        category: true,
        evidence: true,
        comments: {
          where: user.role === 'CIUDADANO' ? { isInternal: false } : {},
        },
        history: true,
      },
    });
    await this.assertCanAccess(report, user);
    return user.role === 'CIUDADANO' && report
      ? this.withoutPriority(report)
      : report;
  }

  async managementQueue(user: AuthenticatedUser, status?: string) {
    this.assertManagementRole(user);

    const actor = await this.prisma.user.findUnique({
      where: { id: user.sub },
      select: { entityName: true },
    });
    if (!actor?.entityName) {
      throw new BadRequestException(
        'Tu cuenta no tiene un ente público configurado',
      );
    }

    const statusWhere: Prisma.ReportWhereInput =
      status === 'archived'
        ? {
            archivedAt: {
              not: null,
              gte: new Date(Date.now() - archivedReportRetentionMs),
            },
          }
        : status
          ? { status: status as ReportStatus }
          : {
              status: { notIn: terminalStatuses },
              archivedAt: null,
            };
    const where: Prisma.ReportWhereInput = {
      ...statusWhere,
      OR: [
        { entityName: actor.entityName },
        { entityName: null },
        ...this.sharedOrganizationFilters(actor.entityName),
        ...this.reportOrganizationFilters(actor.entityName),
      ],
    };

    const items = await this.prisma.report.findMany({
      where,
      include: {
        category: true,
        evidence: true,
        reporter: {
          select: {
            email: true,
            firstName: true,
            lastName: true,
            isAnonymous: true,
          },
        },
        assignee: {
          select: { id: true, email: true, firstName: true, lastName: true },
        },
        comments: {
          where: { isInternal: false },
          include: {
            user: {
              select: { firstName: true, lastName: true, email: true },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
    });

    return {
      items,
      count: items.length,
      filters: { status: status ?? 'active' },
    };
  }

  async managementHistory(user: AuthenticatedUser) {
    let where: Prisma.ReportHistoryWhereInput = {};
    if (user.role !== Role.SUPERADMINISTRADOR) {
      this.assertManagementRole(user);
      const actor = await this.getManagementEntity(user);
      const reportVisibilityFilters = [
        { entityName: actor.entityName },
        { entityName: null },
        ...this.sharedOrganizationFilters(actor.entityName),
        ...this.reportOrganizationFilters(actor.entityName),
      ];
      where = {
        report: {
          is: { OR: reportVisibilityFilters },
        },
      };
    }

    const items = await this.prisma.reportHistory.findMany({
      where,
      select: {
        id: true,
        fromStatus: true,
        toStatus: true,
        changedBy: true,
        createdAt: true,
        report: { select: { id: true, title: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const responsibleIds = [...new Set(items.map((item) => item.changedBy))];
    const responsibleUsers = responsibleIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: responsibleIds } },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            entityName: true,
          },
        })
      : [];
    const usersById = new Map(
      responsibleUsers.map((responsible) => [responsible.id, responsible]),
    );

    return {
      items: items.map(({ changedBy, ...item }) => ({
        ...item,
        responsible: usersById.get(changedBy) ?? null,
      })),
      count: items.length,
    };
  }

  async assignableUsers(user: AuthenticatedUser) {
    this.assertManagementRole(user);
    const actor = managementRoles.includes(user.role)
      ? await this.prisma.user.findUnique({
          where: { id: user.sub },
          select: { entityName: true },
        })
      : null;

    if (managementRoles.includes(user.role) && (!actor || !actor.entityName)) {
      throw new BadRequestException(
        'Tu cuenta no tiene un ente público configurado',
      );
    }

    const where = {
      role: 'FUNCIONARIO' as const,
      status: 'ACTIVO' as const,
      ...(actor ? { entityName: actor.entityName } : {}),
    };

    const items = await this.prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        entityName: true,
      },
      orderBy: [{ entityName: 'asc' }, { firstName: 'asc' }],
    });

    return { items, count: items.length };
  }

  async create(
    reporterId: string,
    dto: CreateReportDto,
    ipAddress: string | undefined,
  ) {
    const ipAbuseProtection = this.ipAbuseProtection;
    if (!ipAbuseProtection) {
      throw new ServiceUnavailableException(
        'La protección de reportes por IP no está configurada',
      );
    }

    const ipHash = ipAbuseProtection.hashIpAddress(ipAddress);

    return this.prisma.$transaction(async (transaction) => {
      await ipAbuseProtection.acquireIpLock(
        transaction,
        'report-creation',
        ipHash,
      );
      const recentReports = await transaction.report.count({
        where: {
          reporterIpHash: ipHash,
          createdAt: { gte: new Date(Date.now() - reportCreationWindowMs) },
        },
      });

      if (recentReports >= reportCreationLimit) {
        throw new HttpException(
          'Se alcanzó el límite de reportes para esta conexión. Inténtalo más tarde.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      const reporter = await transaction.user.findUnique({
        where: { id: reporterId },
        select: { isAnonymous: true, role: true },
      });
      const category = await transaction.category.findUnique({
        where: { id: dto.categoryId },
        select: { name: true },
      });
      if (
        dto.publicMapConsent === true &&
        !isPublicMapCategory(category?.name)
      ) {
        throw new BadRequestException(
          'Esta categoría no puede publicarse en el mapa',
        );
      }
      const organizationOverride = reportOrganizationOverrides.find(
        (route) =>
          route.type === dto.type &&
          normalizeOrganizationName(route.categoryName) ===
            normalizeOrganizationName(category?.name ?? ''),
      );
      const entityName =
        organizationOverride?.organizationName ?? this.organizations[dto.type];
      const configuredOrganization = await transaction.user.findFirst({
        where: {
          entityName,
          status: 'ACTIVO',
          role: {
            in: [Role.FUNCIONARIO, Role.FUNCIONARIO_ADMINISTRADOR],
          },
        },
        select: { id: true },
      });
      const priority = determineReportPriority(
        dto.title,
        dto.description,
        reporter?.isAnonymous ?? false,
      );

      const report = await transaction.report.create({
        data: {
          title: dto.title,
          description: dto.description,
          type: dto.type,
          priority,
          entityName: configuredOrganization ? entityName : null,
          latitude: dto.latitude,
          longitude: dto.longitude,
          address: dto.address,
          reference: dto.reference,
          publicMapConsent: dto.publicMapConsent ?? false,
          reporter: { connect: { id: reporterId } },
          category: { connect: { id: dto.categoryId } },
          emailNotifications:
            reporter?.role === Role.CIUDADANO &&
            !reporter.isAnonymous &&
            dto.emailNotifications === true,
          emailNotificationsResolvedOnly:
            reporter?.role === Role.CIUDADANO &&
            !reporter.isAnonymous &&
            dto.emailNotifications === true &&
            dto.emailNotificationsResolvedOnly === true,
        },
        include: { category: true },
      });

      return reporter?.role === 'SUPERADMINISTRADOR'
        ? report
        : this.withoutPriority(report);
    });
  }

  async uploadEvidence(
    id: string,
    user: AuthenticatedUser,
    file?: UploadedImage,
  ) {
    const report = await this.prisma.report.findUnique({
      where: { id },
      include: { category: true },
    });
    await this.assertCanAccess(report, user);

    if (!file?.buffer) {
      throw new BadRequestException('Adjuntá una imagen JPG, PNG o WebP');
    }

    const detectedMimeType = getImageMimeType(file.buffer);
    if (!detectedMimeType || detectedMimeType !== file.mimetype) {
      throw new BadRequestException('Adjuntá una imagen JPG, PNG o WebP');
    }
    if (file.buffer.byteLength > 5 * 1024 * 1024) {
      throw new BadRequestException('La imagen no puede superar los 5 MB');
    }

    const extension =
      detectedMimeType === 'image/jpeg'
        ? 'jpg'
        : detectedMimeType === 'image/png'
          ? 'png'
          : 'webp';
    const filename = `${randomUUID()}.${extension}`;
    if (!this.evidenceStorage) {
      throw new ServiceUnavailableException(
        'El almacenamiento de evidencias no está configurado',
      );
    }

    try {
      await this.evidenceStorage.put(filename, file.buffer, detectedMimeType);
      return await this.prisma.evidence.create({
        data: { reportId: id, url: filename, type: detectedMimeType },
      });
    } catch (error) {
      try {
        await this.evidenceStorage.delete(filename);
      } catch (cleanupError) {
        throw new AggregateError(
          [error, cleanupError],
          'No se pudo guardar la evidencia ni limpiar el archivo temporal',
        );
      }
      throw error;
    }
  }

  async getEvidence(
    reportId: string,
    evidenceId: string,
    user: AuthenticatedUser,
  ) {
    const report = await this.prisma.report.findUnique({
      where: { id: reportId },
    });

    await this.assertCanAccess(report, user);

    const evidence = await this.prisma.evidence.findFirst({
      where: { id: evidenceId, reportId },
    });

    if (!evidence) {
      throw new NotFoundException('Imagen no encontrada');
    }

    if (!this.evidenceStorage) {
      throw new ServiceUnavailableException(
        'El almacenamiento de evidencias no está configurado',
      );
    }

    const buffer = await this.evidenceStorage.get(evidence.url);
    if (!buffer) {
      throw new NotFoundException('Archivo de imagen no encontrado');
    }
    return { buffer, type: evidence.type };
  }

  async archive(id: string, user: AuthenticatedUser) {
    this.assertManagementRole(user);

    const report = await this.prisma.report.findUnique({
      where: { id },
      include: { category: true },
    });

    if (!report) {
      throw new NotFoundException('Denuncia no encontrada');
    }
    const actor = await this.getManagementEntity(user);
    this.assertReportOrganization(report, actor.entityName);

    if (report.status !== ReportStatus.RECHAZADO) {
      throw new BadRequestException(
        'Solo se pueden archivar denuncias denegadas',
      );
    }

    if (report.archivedAt) {
      return report;
    }

    const archivedReport = await this.prisma.report.update({
      where: { id },
      data: { archivedAt: new Date() },
    });

    return archivedReport;
  }

  async take(id: string, user: AuthenticatedUser) {
    this.assertManagementRole(user);
    const report = await this.prisma.report.findUnique({
      where: { id },
      include: { category: true },
    });
    if (!report) throw new NotFoundException('Denuncia no encontrada');
    const actor = await this.getManagementEntity(user);
    this.assertReportOrganization(report, actor.entityName);
    if (
      managementRoles.includes(user.role) &&
      report.assigneeId &&
      report.assigneeId !== user.sub
    ) {
      throw new ForbiddenException('Esta denuncia ya fue tomada por otro ente');
    }
    if (terminalStatuses.includes(report.status)) {
      throw new ForbiddenException('Esta denuncia ya está cerrada');
    }

    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.report.update({
        where: { id },
        data: {
          assigneeId: user.sub,
          entityName: this.isOrganizationOverride(report, actor.entityName)
            ? (this.getOrganizationOverride(report)?.organizationName ??
              report.entityName ??
              actor.entityName)
            : (report.entityName ?? actor.entityName),
          status: ReportStatus.ASIGNADO,
        },
        include: {
          category: true,
          reporter: {
            select: { id: true, email: true, firstName: true, lastName: true },
          },
          assignee: {
            select: { id: true, email: true, firstName: true, lastName: true },
          },
        },
      });
      if (report.status !== ReportStatus.ASIGNADO) {
        await transaction.reportHistory.create({
          data: {
            reportId: id,
            fromStatus: report.status,
            toStatus: ReportStatus.ASIGNADO,
            changedBy: user.sub,
          },
        });
      }
      return updated;
    });
  }

  async assign(id: string, user: AuthenticatedUser, dto: AssignReportDto) {
    this.assertManagementRole(user);
    const report = await this.prisma.report.findUnique({
      where: { id },
      include: { category: true },
    });
    if (!report) throw new NotFoundException('Denuncia no encontrada');
    const actor = await this.getManagementEntity(user);
    this.assertReportOrganization(report, actor.entityName);
    if (terminalStatuses.includes(report.status)) {
      throw new ForbiddenException('Esta denuncia ya está cerrada');
    }

    const assignee = await this.prisma.user.findFirst({
      where: {
        id: dto.assigneeId,
        role: 'FUNCIONARIO',
        status: 'ACTIVO',
        entityName: actor.entityName,
      },
      select: { id: true, email: true, firstName: true, lastName: true },
    });
    if (!assignee) {
      throw new BadRequestException(
        'El funcionario no pertenece a tu ente o no está activo',
      );
    }
    const nextStatus =
      report.status === ReportStatus.PENDIENTE
        ? ReportStatus.ASIGNADO
        : report.status;

    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.report.update({
        where: { id },
        data: {
          assigneeId: assignee.id,
          entityName: this.isOrganizationOverride(report, actor.entityName)
            ? (this.getOrganizationOverride(report)?.organizationName ??
              report.entityName ??
              actor.entityName)
            : (report.entityName ?? actor.entityName),
          status: nextStatus,
        },
        include: {
          category: true,
          assignee: {
            select: { id: true, email: true, firstName: true, lastName: true },
          },
        },
      });
      if (report.status !== nextStatus) {
        await transaction.reportHistory.create({
          data: {
            reportId: id,
            fromStatus: report.status,
            toStatus: nextStatus,
            changedBy: user.sub,
            comment: `Asignada internamente a ${assignee.firstName || assignee.email}`,
          },
        });
      }
      return updated;
    });
  }

  async changeStatus(
    id: string,
    user: AuthenticatedUser,
    dto: ManageReportDto,
  ) {
    this.assertManagementRole(user);
    const report = await this.prisma.report.findUnique({
      where: { id },
      include: { category: true },
    });
    if (!report) throw new NotFoundException('Denuncia no encontrada');
    const actor = await this.getManagementEntity(user);
    this.assertReportOrganization(report, actor.entityName);
    if (managementRoles.includes(user.role) && report.assigneeId !== user.sub) {
      throw new ForbiddenException('Primero debes tomar esta denuncia');
    }
    const canReopenResolved =
      report.status === ReportStatus.RESUELTO &&
      (dto.status === ReportStatus.PENDIENTE ||
        dto.status === ReportStatus.EN_PROCESO);
    if (terminalStatuses.includes(report.status) && !canReopenResolved) {
      throw new ForbiddenException('Esta denuncia ya está cerrada');
    }

    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.report.update({
        where: { id },
        data: {
          status: dto.status,
          resolvedAt: dto.status === ReportStatus.RESUELTO ? new Date() : null,
          archivedAt:
            dto.status === ReportStatus.RESUELTO ||
            dto.status === ReportStatus.RECHAZADO
              ? (report.archivedAt ?? new Date())
              : null,
        },
        include: {
          category: true,
          reporter: {
            select: { id: true, email: true, firstName: true, lastName: true },
          },
          assignee: {
            select: { id: true, email: true, firstName: true, lastName: true },
          },
        },
      });
      if (report.status !== dto.status) {
        await transaction.reportHistory.create({
          data: {
            reportId: id,
            fromStatus: report.status,
            toStatus: dto.status,
            changedBy: user.sub,
            comment:
              dto.status === ReportStatus.RECHAZADO && dto.rejectionReason
                ? rejectionReasonLabels[dto.rejectionReason]
                : null,
          },
        });
      }
      return { report: updated, previousStatus: report.status };
    });
  }

  async statistics(user: AuthenticatedUser, from?: string, to?: string) {
    if (user.role !== 'SUPERADMINISTRADOR') {
      throw new ForbiddenException(
        'Solo el superadministrador puede consultar las estadísticas',
      );
    }

    const fromDate = from ? this.parseDate(from, 'from') : undefined;
    const toDate = to ? this.parseDate(to, 'to') : undefined;
    if (fromDate && toDate && fromDate > toDate) {
      throw new BadRequestException(
        'La fecha inicial no puede ser posterior a la fecha final',
      );
    }
    const toExclusive = toDate
      ? new Date(toDate.getTime() + 24 * 60 * 60 * 1000)
      : undefined;
    const where: Prisma.ReportWhereInput = {
      ...(fromDate || toExclusive
        ? {
            createdAt: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toExclusive ? { lt: toExclusive } : {}),
            },
          }
        : {}),
    };
    const dateFilters = [
      ...(fromDate ? [Prisma.sql`"createdAt" >= ${fromDate}`] : []),
      ...(toExclusive ? [Prisma.sql`"createdAt" < ${toExclusive}`] : []),
    ];
    const monthlyWhere = dateFilters.length
      ? Prisma.sql`WHERE ${Prisma.join(dateFilters, ' AND ')}`
      : Prisma.empty;

    const [total, byStatus, byType, byPriority, monthly] = await Promise.all([
      this.prisma.report.count({ where }),
      this.prisma.report.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
      }),
      this.prisma.report.groupBy({
        by: ['type'],
        where,
        _count: { _all: true },
      }),
      this.prisma.report.groupBy({
        by: ['priority'],
        where,
        _count: { _all: true },
      }),
      this.prisma.$queryRaw<Array<{ month: string; count: number }>>(
        Prisma.sql`
        SELECT TO_CHAR(DATE_TRUNC('month', "createdAt"), 'YYYY-MM') AS month,
          COUNT(*)::int AS count
        FROM "Report"
        ${monthlyWhere}
        GROUP BY DATE_TRUNC('month', "createdAt")
        ORDER BY month
      `,
      ),
    ]);

    return {
      total,
      byStatus: byStatus.map(({ status, _count }) => ({
        status,
        count: _count._all,
      })),
      byType: byType.map(({ type, _count }) => ({
        type,
        count: _count._all,
      })),
      byPriority: byPriority.map(({ priority, _count }) => ({
        priority,
        count: _count._all,
      })),
      byMonth: monthly,
      filters: { from: from ?? null, to: to ?? null },
    };
  }

  async addComment(id: string, user: AuthenticatedUser, dto: CreateCommentDto) {
    if (!managementRoles.includes(user.role)) {
      throw new ForbiddenException(
        'Solo el personal funcionario puede crear comentarios',
      );
    }

    const report = await this.prisma.report.findUnique({
      where: { id },
      include: { category: true },
    });
    await this.assertCanAccess(report, user);

    const isManagementComment = managementRoles.includes(user.role);
    if (dto.isInternal && !isManagementComment) {
      throw new ForbiddenException(
        'Solo el personal puede crear comentarios internos',
      );
    }

    return this.prisma.comment.create({
      data: {
        content: dto.content.trim(),
        isInternal: isManagementComment && dto.isInternal === true,
        reportId: id,
        userId: user.sub,
      },
      include: {
        user: {
          select: {
            firstName: true,
            lastName: true,
            email: true,
          },
        },
      },
    });
  }

  async update(id: string, user: AuthenticatedUser, dto: UpdateReportDto) {
    const report = await this.prisma.report.findUnique({
      where: { id },
      include: { category: true },
    });
    await this.assertCanAccess(report, user);

    if (dto.status || dto.assigneeId) {
      throw new ForbiddenException(
        'Usa el flujo de gestión para cambiar estado o asignación',
      );
    }
    if (
      dto.publicMapConsent === true &&
      !isPublicMapCategory(report?.category.name)
    ) {
      throw new BadRequestException(
        'Esta categoría no puede publicarse en el mapa',
      );
    }

    const updatedReport = await this.prisma.report.update({
      where: { id },
      data: dto,
    });

    return user.role === 'SUPERADMINISTRADOR'
      ? updatedReport
      : this.withoutPriority(updatedReport);
  }

  async remove(id: string, user: AuthenticatedUser) {
    const report = await this.prisma.report.findUnique({
      where: { id },
      include: { evidence: true },
    });
    await this.assertCanAccess(report, user);
    if (!report) throw new NotFoundException('Denuncia no encontrada');

    const evidenceStorage = this.evidenceStorage;
    if (report.evidence.length > 0 && !evidenceStorage) {
      throw new ServiceUnavailableException(
        'El almacenamiento de evidencias no está configurado',
      );
    }

    if (evidenceStorage) {
      for (const item of report.evidence) {
        await evidenceStorage.delete(item.url);
        await this.prisma.evidence.delete({ where: { id: item.id } });
      }
    }

    await this.prisma.report.delete({ where: { id } });
    return { id, deleted: true };
  }

  private async assertCanAccess(
    report: {
      reporterId: string;
      entityName: string | null;
      type: ReportType;
      title: string;
      category?: { name: string };
    } | null,
    user: AuthenticatedUser,
  ) {
    if (!report) {
      throw new NotFoundException('Denuncia no encontrada');
    }

    if (user.role === 'SUPERADMINISTRADOR') {
      throw new ForbiddenException(
        'El superadministrador no tiene acceso a denuncias',
      );
    }

    if (user.role === 'CIUDADANO' && report.reporterId !== user.sub) {
      throw new ForbiddenException('No tienes acceso a esta denuncia');
    }
    if (managementRoles.includes(user.role)) {
      const actor = await this.getManagementEntity(user);
      this.assertReportOrganization(report, actor.entityName);
    }
  }

  private assertManagementRole(user: AuthenticatedUser) {
    if (!managementRoles.includes(user.role)) {
      throw new ForbiddenException(
        'No tienes permisos para gestionar denuncias',
      );
    }
  }

  private async getManagementEntity(
    user: AuthenticatedUser,
  ): Promise<{ entityName: string }> {
    const actor = await this.prisma.user.findUnique({
      where: { id: user.sub },
      select: { entityName: true },
    });
    if (!actor?.entityName) {
      throw new BadRequestException(
        'Tu cuenta no tiene un ente público configurado',
      );
    }
    return { entityName: actor.entityName };
  }

  private assertReportOrganization(
    report: {
      entityName: string | null;
      type: ReportType;
      title: string;
      category?: { name: string };
    },
    actorEntityName: string,
  ) {
    if (
      !report.entityName ||
      normalizeOrganizationName(report.entityName) ===
        normalizeOrganizationName(actorEntityName)
    ) {
      return;
    }

    if (this.isOrganizationOverride(report, actorEntityName)) {
      return;
    }

    const sharedRoute = sharedReportOrganizations.find(
      ({ type, names }) =>
        type === report.type &&
        names.some(
          (name) =>
            normalizeOrganizationName(name) ===
            normalizeOrganizationName(report.entityName ?? ''),
        ) &&
        names.some(
          (name) =>
            normalizeOrganizationName(name) ===
            normalizeOrganizationName(actorEntityName),
        ),
    );

    if (!sharedRoute) {
      throw new ForbiddenException(
        'Esta denuncia está asignada a otro organismo',
      );
    }
  }

  private sharedOrganizationFilters(actorEntityName: string) {
    const normalizedActor = normalizeOrganizationName(actorEntityName);
    return sharedReportOrganizations.flatMap(({ type, names }) => {
      if (
        !names.some(
          (name) => normalizeOrganizationName(name) === normalizedActor,
        )
      ) {
        return [];
      }

      return names
        .filter((name) => normalizeOrganizationName(name) !== normalizedActor)
        .map((entityName) => ({ entityName, type }));
    });
  }

  private reportOrganizationFilters(actorEntityName: string) {
    const normalizedActor = normalizeOrganizationName(actorEntityName);
    return reportOrganizationOverrides
      .filter((route) =>
        [route.organizationName, ...route.sharedOrganizationNames].some(
          (name) => normalizeOrganizationName(name) === normalizedActor,
        ),
      )
      .flatMap((route) =>
        [route.organizationName, ...route.sharedOrganizationNames]
          .filter((name) => normalizeOrganizationName(name) !== normalizedActor)
          .map((entityName) => ({
            entityName,
            type: route.type,
            category: { is: { name: route.categoryName } },
          })),
      );
  }

  private isOrganizationOverride(
    report: {
      entityName: string | null;
      type: ReportType;
      title: string;
      category?: { name: string };
    },
    actorEntityName: string,
  ) {
    const route = this.getOrganizationOverride(report);
    if (!route) {
      return false;
    }

    const organizations = [
      route.organizationName,
      ...route.sharedOrganizationNames,
    ];
    return (
      organizations.some(
        (name) =>
          normalizeOrganizationName(name) ===
          normalizeOrganizationName(actorEntityName),
      ) &&
      organizations.some(
        (name) =>
          normalizeOrganizationName(name) ===
          normalizeOrganizationName(report.entityName ?? ''),
      )
    );
  }

  private getOrganizationOverride(report: {
    type: ReportType;
    category?: { name: string };
  }) {
    return reportOrganizationOverrides.find(
      (route) =>
        route.type === report.type &&
        normalizeOrganizationName(route.categoryName) ===
          normalizeOrganizationName(report.category?.name ?? ''),
    );
  }

  private parseDate(value: string, field: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new BadRequestException(
        `La fecha ${field} debe tener formato AAAA-MM-DD`,
      );
    }
    const date = new Date(`${value}T00:00:00.000Z`);
    if (
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value
    ) {
      throw new BadRequestException(`La fecha ${field} no es válida`);
    }
    return date;
  }

  private withoutPriority<T extends { priority: ReportPriority }>(
    report: T,
  ): Omit<T, 'priority'> {
    const { priority, ...visibleReport } = report;
    void priority;
    return visibleReport;
  }
}
