import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { UsuariosService } from './usuarios.service';

describe('UsuariosService', () => {
  const actor = { sub: 'superadmin-id', role: Role.SUPERADMINISTRADOR };

  it('returns only grouped, non-identifying account details', async () => {
    const groupBy = jest.fn().mockResolvedValue([
      {
        role: Role.FUNCIONARIO,
        status: 'ACTIVO',
        entityName: 'OSE',
        _count: { _all: 2 },
      },
    ]);
    const service = new UsuariosService({
      user: { groupBy },
    } as unknown as PrismaService);

    await expect(service.findAdministrativeUsers(actor)).resolves.toEqual({
      items: [
        {
          role: Role.FUNCIONARIO,
          status: 'ACTIVO',
          entityName: 'OSE',
          count: 2,
        },
      ],
      count: 2,
    });
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['role', 'status', 'entityName'],
        where: {
          role: {
            in: [
              Role.FUNCIONARIO,
              Role.FUNCIONARIO_ADMINISTRADOR,
              Role.SUPERADMINISTRADOR,
            ],
          },
          isAnonymous: false,
        },
      }),
    );
  });
});
