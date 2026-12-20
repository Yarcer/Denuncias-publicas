import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { getApiErrorMessage } from '../lib/api-error'
import './GestionUsuarios.css'

type AdministrativeRole =
  | 'FUNCIONARIO'
  | 'FUNCIONARIO_ADMINISTRADOR'
  | 'SUPERADMINISTRADOR'
type UserStatus = 'ACTIVO' | 'INACTIVO' | 'BANEADO'

type AdministrativeUserGroup = {
  role: AdministrativeRole
  status: UserStatus
  entityName: string | null
  count: number
}

function roleLabel(role: AdministrativeRole) {
  if (role === 'FUNCIONARIO') return 'Funcionario'
  if (role === 'FUNCIONARIO_ADMINISTRADOR') return 'Funcionario Administrador'
  return 'Superadministrador'
}

function GestionUsuarios() {
  const [users, setUsers] = useState<AdministrativeUserGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    async function fetchInitialUsers() {
      try {
        const response = await api.get('/usuarios/administrativos')
        if (active) {
          setUsers(response.data.data.items)
          setError('')
        }
      } catch (loadError: unknown) {
        if (active) {
          setError(getApiErrorMessage(loadError, 'No se pudieron cargar las cuentas.'))
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void fetchInitialUsers()
    return () => {
      active = false
    }
  }, [])

  return (
    <section className="admin-users-page">
      <header className="admin-users-heading">
        <div>
          <h1>Cuentas administrativas</h1>
          <p>Consultá cantidades por rol y organismo. Las cuentas nuevas se gestionan mediante solicitudes.</p>
        </div>
        <span className="admin-users-count">{users.reduce((total, item) => total + item.count, 0)} cuentas</span>
      </header>

      <div className="admin-users-layout">
        <section className="admin-user-list" aria-labelledby="admin-user-list-title">
          <header>
            <div>
              <h2 id="admin-user-list-title">Resumen de cuentas registradas</h2>
              <p>Los datos personales y credenciales de otras cuentas están protegidos.</p>
            </div>
          </header>

          {error && <p className="admin-users-message admin-users-error" role="alert">{error}</p>}
          {loading ? (
            <p className="admin-user-empty">Cargando resumen…</p>
          ) : users.length === 0 ? (
            <p className="admin-user-empty">Todavía no hay cuentas administrativas.</p>
          ) : (
            <div className="admin-user-table-wrap">
              <table className="admin-user-table">
                <thead>
                  <tr>
                    <th>Rol y organismo</th>
                    <th>Estado</th>
                    <th>Cuentas</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user, index) => (
                    <tr key={`${user.role}-${user.entityName}-${user.status}-${index}`}>
                      <td>
                        <strong>{roleLabel(user.role)}</strong>
                        <span>{user.entityName || 'Sin organismo asignado'}</span>
                      </td>
                      <td>
                        <span className={`admin-user-status admin-user-status-${user.status.toLowerCase()}`}>
                          {user.status === 'ACTIVO' ? 'Habilitado' : 'Deshabilitado'}
                        </span>
                      </td>
                      <td>{user.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </section>
  )
}

export default GestionUsuarios
