import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../lib/api'
import { getApiErrorMessage } from '../lib/api-error'
import './GestionUsuarios.css'

type Category = {
  id: string
  name: string
  description: string | null
  type: 'URBANO' | 'BOMBEROS' | 'POLICIAL'
  active: boolean
}

export default function GestionCategorias() {
  const [categories, setCategories] = useState<Category[]>([])
  const [name, setName] = useState('')
  const [type, setType] = useState<Category['type']>('URBANO')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  async function loadCategories() {
    try {
      const response = await api.get('/categorias', {
        params: { includeInactive: 'true' },
      })
      setCategories(response.data.data.items)
      setError('')
    } catch (loadError: unknown) {
      setError(getApiErrorMessage(loadError, 'No se pudieron cargar las categorías.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true

    async function fetchCategories() {
      try {
        const response = await api.get('/categorias', {
          params: { includeInactive: 'true' },
        })
        if (active) {
          setCategories(response.data.data.items)
          setError('')
        }
      } catch (loadError: unknown) {
        if (active) {
          setError(getApiErrorMessage(loadError, 'No se pudieron cargar las categorías.'))
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void fetchCategories()
    return () => {
      active = false
    }
  }, [])

  async function createCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await api.post('/categorias', {
        name: name.trim(),
        type,
        description: description.trim() || undefined,
        active: true,
      })
      setName('')
      setDescription('')
      setNotice('Categoría creada correctamente.')
      await loadCategories()
    } catch (saveError: unknown) {
      setError(getApiErrorMessage(saveError, 'No se pudo crear la categoría.'))
    } finally {
      setSaving(false)
    }
  }

  async function toggleCategory(category: Category) {
    try {
      await api.patch(`/categorias/${category.id}`, { active: !category.active })
      setNotice(category.active ? 'Categoría desactivada.' : 'Categoría activada.')
      await loadCategories()
    } catch (saveError: unknown) {
      setError(getApiErrorMessage(saveError, 'No se pudo actualizar la categoría.'))
    }
  }

  async function deleteCategory(category: Category) {
    try {
      await api.delete(`/categorias/${category.id}`)
      setNotice('Categoría eliminada.')
      await loadCategories()
    } catch (saveError: unknown) {
      setError(getApiErrorMessage(saveError, 'No se pudo eliminar la categoría.'))
    }
  }

  return (
    <section className="admin-users-page">
      <header className="admin-users-heading">
        <div>
          <h1>Categorías de reportes</h1>
          <p>Creá, activá o desactivá los tipos disponibles para los ciudadanos.</p>
        </div>
      </header>
      <div className="admin-users-layout">
        <form className="admin-user-form" onSubmit={createCategory}>
          <div className="admin-user-form-heading">
            <div>
              <h2>Nueva categoría</h2>
              <p>Las categorías activas aparecen en el formulario de denuncias.</p>
            </div>
          </div>
          <div className="admin-user-fields">
            <label>
              Nombre
              <input
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label>
              Tipo
              <select
                value={type}
                onChange={(event) => setType(event.target.value as Category['type'])}
              >
                <option value="URBANO">Urbano</option>
                <option value="BOMBEROS">Bomberos</option>
                <option value="POLICIAL">Policial</option>
              </select>
            </label>
            <label className="admin-user-field-wide">
              Descripción
              <input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
          </div>
          {error && <p className="admin-users-message admin-users-error" role="alert">{error}</p>}
          {notice && <p className="admin-users-message admin-users-success" role="status">{notice}</p>}
          <button className="admin-user-submit" type="submit" disabled={saving}>
            {saving ? 'Guardando…' : 'Crear categoría'}
          </button>
        </form>
        <section className="admin-user-list">
          <header>
            <div>
              <h2>Catálogo registrado</h2>
              <p>Las categorías con reportes asociados no pueden eliminarse.</p>
            </div>
          </header>
          {loading ? (
            <p className="admin-user-empty">Cargando categorías…</p>
          ) : (
            <div className="admin-user-table-wrap">
              <table className="admin-user-table">
                <thead>
                  <tr>
                    <th>Categoría</th>
                    <th>Tipo</th>
                    <th>Estado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((category) => (
                    <tr key={category.id}>
                      <td>
                        <strong>{category.name}</strong>
                        <span>{category.description || 'Sin descripción'}</span>
                      </td>
                      <td>{category.type}</td>
                      <td>{category.active ? 'Activa' : 'Inactiva'}</td>
                      <td>
                        <button type="button" onClick={() => void toggleCategory(category)}>
                          {category.active ? 'Desactivar' : 'Activar'}
                        </button>
                        <button type="button" onClick={() => void deleteCategory(category)}>
                          Eliminar
                        </button>
                      </td>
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
