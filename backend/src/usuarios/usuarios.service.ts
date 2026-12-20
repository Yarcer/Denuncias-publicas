import { ForbiddenException, Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type AuthenticatedUser = { sub: string; role: string };

const administrativeVisibleRoles: Role[] = [
  Role.FUNCIONARIO,
  Role.FUNCIONARIO_ADMINISTRADOR,
  Role.SUPERADMINISTRADOR,
];

@Injectable()
export class UsuariosService {
  constructor(private readonly prisma: PrismaService) {}

  async findAdministrativeUsers(actor: AuthenticatedUser) {
    this.assertAdministrator(actor);
    const groups = await this.prisma.user.groupBy({
      by: ['role', 'status', 'entityName'],
      where: { role: { in: administrativeVisibleRoles }, isAnonymous: false },
      _count: { _all: true },
      orderBy: [{ role: 'asc' }, { entityName: 'asc' }, { status: 'asc' }],
    });

    const items = groups.map(({ role, status, entityName, _count }) => ({
      role,
      status,
      entityName,
      count: _count._all,
    }));

    return {
      items,
      count: items.reduce((total, item) => total + item.count, 0),
    };
  }

  private assertAdministrator(actor: AuthenticatedUser) {
    if (actor.role !== Role.SUPERADMINISTRADOR) {
      throw new ForbiddenException(
        'Solo un SUPERADMINISTRADOR puede gestionar usuarios',
      );
    }
  }
}
