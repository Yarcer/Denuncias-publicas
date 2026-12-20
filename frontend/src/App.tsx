import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from '@e965/xlsx';
import './App.css';
import { api } from './lib/api';
import { getApiErrorMessage } from './lib/api-error';
import { useAuthStore } from './stores/auth-store';
import CrearDenuncia from './pages/CrearDenuncia'
import PublicReportMap from './components/PublicReportMap'
import { formatReportIdentifier } from './lib/report-id';
import GestionUsuarios from './pages/GestionUsuarios';
import SolicitudesFuncionarios from './pages/SolicitudesFuncionarios';
import puntoReporteLogo from './assets/puntoreporte-logo.png';
import plazaConstitucionMelo from './assets/plaza-constitucion-melo.jpg';
import PublicReportCategoryCarousel from './components/PublicReportCategoryCarousel';
import TurnstileWidget from './components/TurnstileWidget';
import GestionCategorias from './pages/GestionCategorias';

type AuthRoute =
  | 'home'
  | 'access'
  | 'login'
  | 'register'
  | 'anonymous'
  | 'management-login'
  | 'superadmin-login';

function getAuthRoute(pathname = window.location.pathname): AuthRoute {
  if (pathname === '/') return 'home';
  if (pathname === '/acceso') return 'access';
  if (pathname === '/gestion/login') return 'management-login';
  if (pathname === '/superadmin/login') return 'superadmin-login';
  if (pathname === '/registro') return 'register';
  if (pathname === '/anonimo') return 'anonymous';
  return 'login';
}

type Report = {
  id: string;
  title: string;
  description: string;
  status: string;
  priority?: string;
  rejectionReason?: string | null;
  publicMapConsent?: boolean;
  category?: {
    id: string;
    name: string;
    type: string;
  };
  comments?: Array<{
    id: string;
    content: string;
    createdAt: string;
    user: { firstName?: string | null; lastName?: string | null; email: string };
  }>;
};
type ManagedReport = Report & {
  type?: string;
  entityName?: string | null;
  createdAt: string;
  archivedAt?: string | null;
  category?: {
    id: string;
    name: string;
    type: string;
  }
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  reporter?: {
    email: string;
    firstName?: string | null;
    lastName?: string | null;
    isAnonymous: boolean;
  };
  assignee?: {
    id: string;
    email: string;
    firstName?: string | null;
    lastName?: string | null;
  } | null;
  evidence?: {
    id: string;
    url: string;
    type: string;
  }[];
};

const rejectionReasons = [
  { value: 'DUPLICATE', label: 'Reporte duplicado' },
  { value: 'INSUFFICIENT_INFORMATION', label: 'Información insuficiente' },
  { value: 'ISSUE_NOT_FOUND', label: 'No se encontró el problema' },
] as const;
const rejectionReasonRequiredMessage = 'Seleccioná el motivo del rechazo.';

function normalizeExportValue(value: string | number | null | undefined): string {
  const normalized = String(value ?? '').replace(/\r?\n/g, ' ');
  return normalized.replace(/"/g, '""');
}

function buildExportRows(reports: ManagedReport[]) {
  return reports.map((item) => ({
    'ID': item.id,
    'Título': item.title,
    'Descripción': item.description,
    'Estado': item.status.replace(/_/g, ' '),
    'Prioridad': item.priority ?? 'Sin prioridad',
    'Organismo': item.entityName ?? 'Sin asignar',
    'Dirección': item.address ?? 'Sin dirección',
    'Ciudadano': item.reporter?.isAnonymous ? 'Anónimo' : `${item.reporter?.firstName ?? ''} ${item.reporter?.lastName ?? ''}`.trim() || item.reporter?.email || 'Ciudadano',
    'Email': item.reporter?.email ?? '',
    'Latitud': item.latitude ?? '',
    'Longitud': item.longitude ?? '',
    'Asignado a': item.assignee?.email ?? 'Sin asignar',
  }));
}

function downloadExportFile(filename: string, content: string | Blob, mimeType: string) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}


type AssignableUser = {
  id: string;
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  entityName?: string | null;
};

function EmergencyShortcuts() {
  const hotlines = [
    { label: 'Emergencias', number: '911', description: 'Atención inmediata' },
    { label: 'Bomberos', number: '104', description: 'Incendios y rescates' },
    { label: 'Emergencia médica', number: '105', description: 'Asistencia médica' },
  ];

  return (
    <section className="emergency-shortcuts" aria-label="Teléfonos de emergencia de Uruguay">
      <div className="emergency-heading">
        <span aria-hidden="true">!</span>
        <div>
          <h2>¿Es una emergencia?</h2>
          <p>Usá estos accesos directos para llamar.</p>
        </div>
      </div>
      <div className="emergency-links">
        {hotlines.map((hotline) => (
          <a key={hotline.number} href={`tel:${hotline.number}`}>
            <strong>{hotline.number}</strong>
            <span>{hotline.label}</span>
            <small>{hotline.description}</small>
          </a>
        ))}
      </div>
    </section>
  );
}

function PublicHomePage({
  onNavigate,
  error,
  anonymousChallengeActive,
  anonymousLoginLoading,
  onAnonymousReport,
  onAnonymousToken,
  turnstileResetVersion,
}: {
  onNavigate: (route: AuthRoute) => void;
  error: string;
  anonymousChallengeActive: boolean;
  anonymousLoginLoading: boolean;
  onAnonymousReport: () => void;
  onAnonymousToken: (token: string) => void;
  turnstileResetVersion: number;
}) {
  return (
    <main className="public-home-page">
      <header className="public-home-header">
        <a
          className="public-home-brand"
          href="/"
          aria-label="PuntoReporte, inicio"
          onClick={(event) => {
            event.preventDefault();
            onNavigate('home');
          }}
        >
          <img src={puntoReporteLogo} alt="PuntoReporte" />
        </a>
        <nav className="public-home-nav" aria-label="Navegación principal">
          <a
            href="/acceso"
            onClick={(event) => {
              event.preventDefault();
              onNavigate('access');
            }}
          >
            Iniciar sesión
          </a>
        </nav>
      </header>
      {error && <p className="public-home-error" role="alert">{error}</p>}

      <section className="public-home-hero" aria-labelledby="public-home-title">
        <div className="public-home-hero-copy">
          <PublicReportCategoryCarousel />

          <span className="public-home-kicker">MELO · CERRO LARGO</span>
          <h1 id="public-home-title">
            Una ciudad mejor empieza con <span>tu voz.</span>
          </h1>
          <p>
            Reportá problemas de tu entorno y ayudá a mejorar los espacios y
            servicios que compartimos.
          </p>
          <button
            type="button"
            className="public-home-report-cta"
            onClick={onAnonymousReport}
            disabled={anonymousLoginLoading}
          >
            {anonymousLoginLoading
              ? 'Preparando formulario...'
              : anonymousChallengeActive
                ? 'Cancelar reporte anónimo'
                : 'Realizar reporte anónimo'}
          </button>
          {anonymousChallengeActive && (
            <TurnstileWidget
              action="anonymous_login"
              onToken={onAnonymousToken}
              resetVersion={turnstileResetVersion}
            />
          )}
        </div>
        <PublicReportMap />
      </section>

      <section className="public-home-benefits" aria-label="Cómo funciona PuntoReporte">
        <article>
          <span className="public-home-benefit-number">01</span>
          <div>
            <h2>Contanos qué pasa</h2>
            <p>Describí el problema y señalá dónde ocurre.</p>
          </div>
        </article>
        <article>
          <span className="public-home-benefit-number">02</span>
          <div>
            <h2>Lo hacemos llegar</h2>
            <p>Tu reporte se deriva al equipo correspondiente.</p>
          </div>
        </article>
        <article>
          <span className="public-home-benefit-number">03</span>
          <div>
            <h2>Seguimos el avance</h2>
            <p>Con una cuenta, podés consultar el estado de tus reportes.</p>
          </div>
        </article>
      </section>

      <EmergencyShortcuts />

      <footer className="public-home-footer">
        <div className="public-home-footer-links">
          <span className="public-home-copyright">
            © 2026 PuntoReporte. Todos los derechos reservados.
          </span>
          <nav className="public-home-contact-links" aria-label="Contacto">
            <span>Contactanos:</span>
            <a
              className="public-home-social-link"
              href="mailto:puntoreporte@gmail.com"
              aria-label="Enviar mail a PuntoReporte"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="m4 7 8 6 8-6" />
              </svg>
              <span>puntoreporte@gmail.com</span>
            </a>
            <a
              className="public-home-social-link"
              href="https://www.instagram.com/puntoreporte2026/"
              target="_blank"
              rel="noreferrer"
              aria-label="PuntoReporte en Instagram"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="5" />
                <circle cx="12" cy="12" r="4" />
                <circle className="public-home-instagram-dot" cx="17.5" cy="6.5" r="1" />
              </svg>
              <span>Instagram</span>
            </a>
          </nav>
          <div className="public-home-staff-links">
            <a
              className="public-home-staff-link"
              href="/gestion/login"
              onClick={(event) => {
                event.preventDefault();
                onNavigate('management-login');
              }}
            >
              Acceso para funcionarios <span aria-hidden="true">→</span>
            </a>
            <a
              className="public-home-staff-link"
              href="/superadmin/login"
              onClick={(event) => {
                event.preventDefault();
                onNavigate('superadmin-login');
              }}
            >
              Acceso superadministrador <span aria-hidden="true">→</span>
            </a>
          </div>
        </div>
      </footer>
    </main>
  );
}

function PublicAccessPage({
  onNavigate,
  error,
  anonymousChallengeActive,
  anonymousLoginLoading,
  onAnonymousReport,
  onAnonymousToken,
  turnstileResetVersion,
}: {
  onNavigate: (route: AuthRoute) => void;
  error: string;
  anonymousChallengeActive: boolean;
  anonymousLoginLoading: boolean;
  onAnonymousReport: () => void;
  onAnonymousToken: (token: string) => void;
  turnstileResetVersion: number;
}) {
  const options: { label: string; route: AuthRoute; description: string }[] = [
    { label: 'Iniciar sesión', route: 'login', description: 'Accedé a tu cuenta ciudadana.' },
    { label: 'Crear cuenta', route: 'register', description: 'Registrate para seguir tus reportes.' },
    { label: 'Entrar como anónimo', route: 'anonymous', description: 'Continuá sin crear una cuenta.' },
  ];

  return (
    <main className="public-access-page">
      <div className="public-access-backdrop" aria-hidden="true">
        <img src={plazaConstitucionMelo} alt="" />
      </div>
      <section className="public-access-card" aria-labelledby="public-access-title">
        <a
          className="public-access-home-link"
          href="/"
          onClick={(event) => {
            event.preventDefault();
            onNavigate('home');
          }}
        >
          <span aria-hidden="true">←</span> Volver al inicio
        </a>
        <img className="public-access-logo" src={puntoReporteLogo} alt="PuntoReporte" />
        <h1 id="public-access-title">¿Cómo querés continuar?</h1>
        <p>Elegí una opción para acceder al portal ciudadano.</p>
        <nav className="public-access-options" aria-label="Opciones de acceso">
          {options.map((option, index) => (
            <a
              key={option.route}
              className={`public-access-option${index === 0 ? ' public-access-option-primary' : ''}`}
              href={option.route === 'login' ? '/login' : option.route === 'register' ? '/registro' : '/anonimo'}
              onClick={(event) => {
                event.preventDefault();
                if (option.route === 'anonymous') {
                  onAnonymousReport();
                  return;
                }
                onNavigate(option.route);
              }}
            >
              <span>
                <strong>{option.label}</strong>
                <small>{option.description}</small>
              </span>
              <b aria-hidden="true">→</b>
            </a>
          ))}
        </nav>
        {anonymousChallengeActive && (
          <>
            <TurnstileWidget
              action="anonymous_login"
              onToken={onAnonymousToken}
              resetVersion={turnstileResetVersion}
            />
            {anonymousLoginLoading && (
              <p className="public-login-error" role="status">
                Verificando y preparando el formulario...
              </p>
            )}
          </>
        )}
        {error && <p className="public-login-error" role="alert">{error}</p>}
      </section>
    </main>
  );
}

function PublicLoginPage({
  credentials,
  onCredentialChange,
  showPassword,
  onTogglePassword,
  onSubmit,
  error,
  onNavigate,
}: {
  credentials: { email: string; password: string };
  onCredentialChange: (field: 'email' | 'password', value: string) => void;
  showPassword: boolean;
  onTogglePassword: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  error: string;
  onNavigate: (route: AuthRoute) => void;
}) {
  return (
    <main className="public-access-page">
      <div className="public-access-backdrop" aria-hidden="true">
        <img src={plazaConstitucionMelo} alt="" />
      </div>
      <section className="public-access-card public-login-card" aria-labelledby="public-login-title">
        <a
          className="public-access-home-link"
          href="/acceso"
          onClick={(event) => {
            event.preventDefault();
            onNavigate('access');
          }}
        >
          <span aria-hidden="true">←</span> Volver a las opciones
        </a>
        <img className="public-access-logo" src={puntoReporteLogo} alt="PuntoReporte" />
        <h1 id="public-login-title">Iniciar sesión</h1>
        <p>Ingresá con el correo y la contraseña de tu cuenta.</p>
        <form className="public-login-form" onSubmit={onSubmit}>
          <label htmlFor="public-login-email">Correo electrónico</label>
          <input
            id="public-login-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="nombre@correo.com"
            required
            value={credentials.email}
            onChange={(event) => onCredentialChange('email', event.target.value)}
          />
          <label htmlFor="public-login-password">Contraseña</label>
          <div className="public-login-password">
            <input
              id="public-login-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Ingresá tu contraseña"
              required
              minLength={6}
              value={credentials.password}
              onChange={(event) => onCredentialChange('password', event.target.value)}
            />
            <button
              type="button"
              className="public-login-password-toggle"
              onClick={onTogglePassword}
              aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              aria-pressed={showPassword}
            >
              {showPassword ? 'Ocultar' : 'Mostrar'}
            </button>
          </div>
          {error && <p className="public-login-error" role="alert">{error}</p>}
          <button className="public-login-submit" type="submit">Entrar</button>
        </form>
        <a
          className="public-login-home-link"
          href="/"
          onClick={(event) => {
            event.preventDefault();
            onNavigate('home');
          }}
        >
          Volver al inicio
        </a>
      </section>
    </main>
  );
}

function PublicRegisterPage({
  credentials,
  onCredentialChange,
  showPassword,
  onTogglePassword,
  onSubmit,
  error,
  onNavigate,
  onTurnstileToken,
  turnstileResetVersion,
}: {
  credentials: {
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    confirmPassword: string;
  };
  onCredentialChange: (
    field: 'firstName' | 'lastName' | 'email' | 'password' | 'confirmPassword',
    value: string,
  ) => void;
  showPassword: boolean;
  onTogglePassword: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  error: string;
  onNavigate: (route: AuthRoute) => void;
  onTurnstileToken: (token: string) => void;
  turnstileResetVersion: number;
}) {
  return (
    <main className="public-access-page">
      <div className="public-access-backdrop" aria-hidden="true">
        <img src={plazaConstitucionMelo} alt="" />
      </div>
      <section className="public-access-card public-login-card public-register-card" aria-labelledby="public-register-title">
        <a
          className="public-access-home-link"
          href="/acceso"
          onClick={(event) => {
            event.preventDefault();
            onNavigate('access');
          }}
        >
          <span aria-hidden="true">←</span> Volver a las opciones
        </a>
        <img className="public-access-logo" src={puntoReporteLogo} alt="PuntoReporte" />
        <h1 id="public-register-title">Crear cuenta</h1>
        <p>Registrate para crear y seguir tus reportes.</p>
        <form className="public-login-form" onSubmit={onSubmit}>
          <div className="public-register-name-fields">
            <label>
              Nombre
              <input
                autoComplete="given-name"
                placeholder="Tu nombre"
                required
                value={credentials.firstName}
                onChange={(event) => onCredentialChange('firstName', event.target.value)}
              />
            </label>
            <label>
              Apellido
              <input
                autoComplete="family-name"
                placeholder="Tu apellido"
                required
                value={credentials.lastName}
                onChange={(event) => onCredentialChange('lastName', event.target.value)}
              />
            </label>
          </div>
          <label htmlFor="public-register-email">Correo electrónico</label>
          <input
            id="public-register-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="nombre@correo.com"
            required
            value={credentials.email}
            onChange={(event) => onCredentialChange('email', event.target.value)}
          />
          <label htmlFor="public-register-password">Contraseña</label>
          <input
            id="public-register-password"
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Ingresá una contraseña"
            required
            minLength={6}
            value={credentials.password}
            onChange={(event) => onCredentialChange('password', event.target.value)}
          />
          <label htmlFor="public-register-confirm-password">Confirmar contraseña</label>
          <input
            id="public-register-confirm-password"
            name="confirmPassword"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Ingresá nuevamente la contraseña"
            required
            minLength={6}
            value={credentials.confirmPassword}
            onChange={(event) => onCredentialChange('confirmPassword', event.target.value)}
          />
          <button
            type="button"
            className="public-register-password-toggle"
            onClick={onTogglePassword}
            aria-label={showPassword ? 'Ocultar contraseñas' : 'Mostrar contraseñas'}
            aria-pressed={showPassword}
          >
            {showPassword ? 'Ocultar contraseñas' : 'Mostrar contraseñas'}
          </button>
          <TurnstileWidget
            action="register"
            onToken={onTurnstileToken}
            resetVersion={turnstileResetVersion}
          />
          {error && <p className="public-login-error" role="alert">{error}</p>}
          <button className="public-login-submit" type="submit">Crear mi cuenta</button>
        </form>
        <a
          className="public-login-home-link"
          href="/login"
          onClick={(event) => {
            event.preventDefault();
            onNavigate('login');
          }}
        >
          Ya tengo cuenta · Iniciar sesión
        </a>
      </section>
    </main>
  );
}

type StatisticGroup = { status?: string; type?: string; priority?: string; count: number };
type StatisticsData = {
  total: number;
  byStatus: StatisticGroup[];
  byType: StatisticGroup[];
  byPriority: StatisticGroup[];
  byMonth: { month: string; count: number }[];
};

function GeneralStatistics() {
  const [statistics, setStatistics] = useState<StatisticsData | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadStatistics() {
      try {
        const response = await api.get('/denuncias/gestion/estadisticas', {
          params: { ...(from ? { from } : {}), ...(to ? { to } : {}) },
        });
        if (active) {
          setStatistics(response.data.data);
          setError('');
        }
      } catch (loadError: unknown) {
        if (active) {
          setError(
            getApiErrorMessage(
              loadError,
              'No se pudieron cargar las estadísticas.',
            ),
          );
        }
      }
    }

    void loadStatistics();
    return () => {
      active = false;
    };
  }, [from, to]);

  const sections = statistics
    ? [
      {
        title: 'Por estado',
        items: statistics.byStatus.map((item) => ({
          label: item.status?.replace(/_/g, ' ') ?? '',
          count: item.count,
        })),
      },
      {
        title: 'Por tipo',
        items: statistics.byType.map((item) => ({
          label: item.type ?? '',
          count: item.count,
        })),
      },
      {
        title: 'Por prioridad',
        items: statistics.byPriority.map((item) => ({
          label: item.priority ?? '',
          count: item.count,
        })),
      },
    ]
    : [];
  const maximumMonthlyCount = Math.max(
    1,
    ...(statistics?.byMonth.map((item) => item.count) ?? []),
  );

  return (
    <section className="statistics-page">
      <header className="statistics-header">
        <div>
          <h1>Estadísticas generales</h1>
          <p>Resumen de denuncias registradas en el sistema.</p>
        </div>
        <div className="statistics-date-filters">
          <label>
            Desde
            <input
              type="date"
              value={from}
              max={to || undefined}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label>
            Hasta
            <input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
        </div>
      </header>

      {error && <p className="error">{error}</p>}
      {statistics && (
        <>
          <article className="statistics-total">
            <span>Total de denuncias</span>
            <strong>{statistics.total}</strong>
          </article>
          <div className="statistics-grid">
            {sections.map((section) => (
              <article className="statistics-card" key={section.title}>
                <h2>{section.title}</h2>
                {section.items.length ? (
                  section.items.map((item) => (
                    <div className="statistics-row" key={item.label}>
                      <span>{item.label}</span>
                      <strong>{item.count}</strong>
                    </div>
                  ))
                ) : (
                  <p>No hay datos para el período.</p>
                )}
              </article>
            ))}
            <article className="statistics-card statistics-monthly">
              <h2>Evolución mensual</h2>
              {statistics.byMonth.length ? (
                statistics.byMonth.map((item) => (
                  <div className="statistics-row" key={item.month}>
                    <span>{item.month}</span>
                    <div className="statistics-bar-track">
                      <div
                        className="statistics-bar"
                        style={{
                          width: `${(item.count / maximumMonthlyCount) * 100}%`,
                        }}
                      />
                    </div>
                    <strong>{item.count}</strong>
                  </div>
                ))
              ) : (
                <p>No hay datos para el período.</p>
              )}
            </article>
          </div>
        </>
      )}
    </section>
  );
}

function ReportImage({
  reportId,
  evidenceId,
}: {
  reportId: string;
  evidenceId: string;
}) {
  const [imageUrl, setImageUrl] = useState('');
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let url = '';
    let active = true;

    async function loadImage() {
      try {
        const response = await api.get(
          `/denuncias/${reportId}/evidencia/${evidenceId}`,
          { responseType: 'blob' },
        );

        url = URL.createObjectURL(response.data);

        if (active) {
          setImageUrl(url);
        } else {
          URL.revokeObjectURL(url);
        }
      } catch {
        // Si falla la foto, el reporte igualmente se muestra.
      }
    }

    void loadImage();

    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [reportId, evidenceId]);

  useEffect(() => {
    if (!expanded) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setExpanded(false);
      }
    }

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [expanded]);

  if (!imageUrl) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setExpanded(true)}
        aria-label="Ampliar foto del reporte"
        style={{
          display: 'block',
          padding: 0,
          border: 0,
          background: 'none',
          cursor: 'pointer',
          marginTop: '12px',
        }}
      >
        <img
          src={imageUrl}
          alt="Foto adjunta al reporte"
          style={{
            display: 'block',
            width: '180px',
            maxHeight: '140px',
            objectFit: 'cover',
            borderRadius: '8px',
          }}
        />
      </button>

      {expanded && (
        <div
          onClick={() => setExpanded(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(0, 0, 0, 0.85)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            cursor: 'default',
          }}
        >
          <button
            type="button"
            onClick={() => setExpanded(false)}
            aria-label="Cerrar foto"
            style={{
              position: 'absolute',
              top: '20px',
              right: '20px',
              fontSize: '28px',
              cursor: 'pointer',
            }}
          >
            ×
          </button>

          <img
            src={imageUrl}
            alt="Foto ampliada del reporte"
            onClick={(event) => event.stopPropagation()}
            style={{
              maxWidth: '100%',
              maxHeight: '90vh',
              objectFit: 'contain',
              cursor: 'default',
            }}
          />
        </div>
      )}
    </>
  );

}

function ManagementHistory() {
  const [items, setItems] = useState<Array<{
    id: string;
    fromStatus: string;
    toStatus: string;
    createdAt: string;
    report: { id: string; title: string };
    responsible: { firstName?: string | null; lastName?: string | null; email: string } | null;
  }>>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void api.get('/denuncias/gestion/historial')
      .then((response) => {
        if (active) setItems(response.data.data.items);
      })
      .catch((loadError: unknown) => {
        if (active) setError(getApiErrorMessage(loadError, 'No se pudo cargar el historial.'));
      });
    return () => { active = false; };
  }, []);

  return (
    <section className="admin-users-page">
      <header className="admin-users-heading">
        <div>
          <h1>Historial de cambios</h1>
          <p>Movimientos de estado registrados en los reportes de toda la plataforma.</p>
        </div>
      </header>
      {error && <p className="admin-users-message admin-users-error" role="alert">{error}</p>}
      <section className="admin-user-list">
        {items.length === 0 ? (
          <p className="admin-user-empty">No hay cambios registrados.</p>
        ) : (
          <div className="admin-user-table-wrap">
            <table className="admin-user-table">
              <thead><tr><th>Reporte</th><th>Cambio</th><th>Responsable</th><th>Fecha</th></tr></thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td><strong>{item.report.title}</strong><span>{formatReportIdentifier(item.report.id)}</span></td>
                    <td>{item.fromStatus.replace(/_/g, ' ')} → {item.toStatus.replace(/_/g, ' ')}</td>
                    <td>{item.responsible ? `${item.responsible.firstName ?? ''} ${item.responsible.lastName ?? ''}`.trim() || item.responsible.email : 'No disponible'}</td>
                    <td>{new Date(item.createdAt).toLocaleString('es-UY')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}

function ManagementDashboard({
  isAdmin,
  isEntityAdmin,
  currentUserId,
  onLogout,
}: {
  isAdmin: boolean;
  isEntityAdmin: boolean;
  currentUserId: string;
  onLogout: () => void;
}) {
  const signedInUser = useAuthStore((state) => state.user);
  const signedInCsrfToken = useAuthStore((state) => state.csrfToken);
  const updateSession = useAuthStore((state) => state.setSession);
  const [reports, setReports] = useState<ManagedReport[]>([]);
  const [assignableUsers, setAssignableUsers] = useState<AssignableUser[]>([]);
  const [rejectionReasonsByReport, setRejectionReasonsByReport] =
    useState<Record<string, string>>({});
  const [isSubmittingRejectionFor, setIsSubmittingRejectionFor] =
    useState<string | null>(null);
  const [managementView, setManagementView] = useState<
    'home' | 'reports' | 'users' | 'statistics' | 'requests' | 'categories' | 'history'
  >('home');
  const [managementCommentDrafts, setManagementCommentDrafts] =
    useState<Record<string, string>>({});
  const [managementCommentSavingId, setManagementCommentSavingId] =
    useState<string | null>(null);
  const [dateOrder, setDateOrder] = useState<'newest' | 'oldest'>('newest');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [modalityFilter, setModalityFilter] = useState('');
  const [filter, setFilter] = useState('active');
  const [isKanbanView, setIsKanbanView] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [error, setError] = useState('');
  const [accountError, setAccountError] = useState('');
  const accountName = [signedInUser?.firstName, signedInUser?.lastName]
    .filter(Boolean)
    .join(' ') || signedInUser?.email || 'Cuenta activa';
  const accountInitials = accountName
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase('es-UY'))
    .join('');
  const accountRole = isAdmin
    ? 'Gestión de superadministrador'
    : isEntityAdmin
      ? 'Gestión de administrador de ente público'
      : 'Gestión de funcionario';
  const accountEntity = isAdmin
    ? 'Ámbito global'
    : `Ente público: ${signedInUser?.entityName || 'No informado'}`;

  useEffect(() => {
    let active = true;

    async function refreshManagementUser() {
      try {
        const response = await api.get('/auth/me');
        if (active) {
          updateSession(
            response.data.data.user,
            response.data.data.csrfToken ?? signedInCsrfToken ?? '',
          );
          setAccountError('');
        }
      } catch (accountLoadError: unknown) {
        if (active) {
          setAccountError(
            getApiErrorMessage(accountLoadError, 'No se pudo actualizar la información de la cuenta.'),
          );
        }
      }
    }

    void refreshManagementUser();
    return () => {
      active = false;
    };
  }, [signedInCsrfToken, updateSession]);

  async function fetchManagementReports(
    selectedStatus: string,
    includeResolved: boolean,
  ): Promise<ManagedReport[]> {
    const responses = await Promise.all([
      api.get(
        '/denuncias/gestion/bandeja',
        selectedStatus === 'active' ? {} : { params: { status: selectedStatus } },
      ),
      ...(includeResolved
        ? [api.get('/denuncias/gestion/bandeja', { params: { status: 'RESUELTO' } })]
        : []),
    ]);
    return responses.flatMap((response) => response.data.data.items as ManagedReport[]);
  }

  async function loadReports(selectedStatus = filter) {
    if (isAdmin) return;
    try {
      setReports(await fetchManagementReports(
        selectedStatus,
        isKanbanView && selectedStatus === 'active',
      ));
      setError('');
    } catch (loadError: unknown) {
      setError(getApiErrorMessage(loadError, 'No se pudo cargar la bandeja.'));
    }
  }

  async function addManagementReportComment(id: string) {
    const content = managementCommentDrafts[id]?.trim();
    if (!content) return;

    setManagementCommentSavingId(id);
    setError('');
    try {
      await api.post(`/denuncias/${id}/comentarios`, {
        content,
        isInternal: false,
      });
      setManagementCommentDrafts((current) => ({ ...current, [id]: '' }));
      await loadReports(filter);
    } catch (commentError: unknown) {
      setError(getApiErrorMessage(commentError, 'No se pudo agregar el comentario.'));
    } finally {
      setManagementCommentSavingId(null);
    }
  }

  useEffect(() => {
    if (isAdmin) return;
    let active = true;

    async function fetchReports() {
      try {
        const items = await fetchManagementReports(
          filter,
          isKanbanView && filter === 'active',
        );
        if (active) {
          setReports(items);
          setError('');
        }
      } catch (loadError: unknown) {
        if (active) {
          setError(getApiErrorMessage(loadError, 'No se pudo cargar la bandeja.'));
        }
      }
    }

    void fetchReports();
    return () => {
      active = false;
    };
  }, [filter, isAdmin, isKanbanView]);

  function exportReports(format: 'csv' | 'xlsx' | 'pdf') {
    if (!visibleReports.length) {
      setError('No hay reportes visibles para exportar.');
      return;
    }

    const rows = buildExportRows(visibleReports);
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const baseName = `denuncias-${filter === 'active' ? 'todas' : filter}-${timestamp}`;

    if (format === 'csv') {
      const headers = Object.keys(rows[0]);
      const csvContent = [
        headers.join(','),
        ...rows.map((row) => headers.map((header) => `"${normalizeExportValue(row[header as keyof typeof row])}"`).join(',')),
      ].join('\n');

      downloadExportFile(`${baseName}.csv`, csvContent, 'text/csv;charset=utf-8;');
      return;
    }

    if (format === 'xlsx') {
      const sheet = XLSX.utils.json_to_sheet(rows);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, sheet, 'Denuncias');
      XLSX.writeFile(workbook, `${baseName}.xlsx`);
      return;
    }

    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const headers = Object.keys(rows[0]);
    const tableRows = rows.map((row) => headers.map((header) => row[header as keyof typeof row] ?? ''));

    doc.setFontSize(16);
    doc.text('Listado de denuncias', 40, 48);
    doc.setFontSize(10);
    doc.text(`Exportado: ${new Date().toLocaleString('es-UY')}`, 40, 66);

    autoTable(doc, {
      head: [headers],
      body: tableRows,
      startY: 84,
      margin: { left: 40, right: 40 },
      styles: { fontSize: 7, cellPadding: 4 },
      headStyles: { fillColor: [21, 86, 181], textColor: 255 },
      alternateRowStyles: { fillColor: [247, 250, 255] },
    });

    doc.save(`${baseName}.pdf`);
  }

  useEffect(() => {
    if (isAdmin) return;
    async function loadAssignableUsers() {
      try {
        const response = await api.get('/denuncias/gestion/funcionarios');
        setAssignableUsers(response.data.data.items);
      } catch (loadError: unknown) {
        setError(getApiErrorMessage(loadError, 'No se pudieron cargar los funcionarios.'));
      }
    }

    void loadAssignableUsers();
  }, [isAdmin]);

  async function archiveReport(id: string) {
    try {
      await api.patch(`/denuncias/${id}/archivar`);
      await loadReports();
    } catch (archiveError: unknown) {
      setError(getApiErrorMessage(archiveError, 'No se pudo archivar la denuncia.'));
    }
  }

  async function takeReport(id: string) {
    try {
      await api.post(`/denuncias/${id}/tomar`);
      await loadReports();
    } catch (takeError: unknown) {
      setError(getApiErrorMessage(takeError, 'No se pudo tomar la denuncia.'));
    }
  }

  async function assignReport(id: string, assigneeId: string) {
    try {
      await api.patch(`/denuncias/${id}/asignar`, { assigneeId });
      await loadReports();
    } catch (assignError: unknown) {
      setError(getApiErrorMessage(assignError, 'No se pudo asignar la denuncia.'));
    }
  }

  async function changeStatus(id: string, status: string) {
    const rejectionReason = rejectionReasonsByReport[id];

    if (status === 'RECHAZADO' && !rejectionReason) {
      setError(rejectionReasonRequiredMessage);
      return;
    }
    if (status === 'RECHAZADO') setIsSubmittingRejectionFor(id);

    try {
      await api.patch(`/denuncias/${id}/estado`, {
        status,
        ...(status === 'RECHAZADO' ? { rejectionReason } : {}),
      });

      if (status === 'RECHAZADO') {
        setRejectionReasonsByReport((current) => {
          const next = { ...current };
          delete next[id];
          return next;
        });
      }

      await loadReports();
    } catch (statusError: unknown) {
      setError(getApiErrorMessage(statusError, 'No se pudo actualizar el estado.'));
    } finally {
      if (status === 'RECHAZADO') setIsSubmittingRejectionFor(null);
    }
  }

  async function moveReportToStatus(id: string, status: string) {
    const report = reports.find((item) => item.id === id);
    if (!report || report.status === status) return;
    if (report.assignee && report.assignee.id !== currentUserId) return;

    try {
      if (!report.assignee) {
        await api.post(`/denuncias/${id}/tomar`);
      }
      await api.patch(`/denuncias/${id}/estado`, { status });
      await loadReports();
      setError('');
    } catch (statusError: unknown) {
      setError(getApiErrorMessage(statusError, 'No se pudo actualizar el estado.'));
      await loadReports();
    }
  }

  const filterLabels: Record<string, string> = {
    active: 'Todos los reportes',
    PENDIENTE: 'Pendientes',
    ASIGNADO: 'Asignadas',
    EN_REVISION: 'En revisión',
    EN_PROCESO: 'En proceso',
    RESUELTO: 'Resueltas',
    RECHAZADO: 'Denegadas',
    archived: 'Archivadas',
  };

  function changeReportFilter(selectedFilter: string) {
    setFilter(selectedFilter);
    if (selectedFilter !== 'active') setIsKanbanView(false);
  }

  const kanbanColumns = [
    { title: 'Pendiente', status: 'PENDIENTE', statuses: ['PENDIENTE', 'ASIGNADO', 'EN_REVISION'] },
    { title: 'En proceso', status: 'EN_PROCESO', statuses: ['EN_PROCESO'] },
    { title: 'Realizada', status: 'RESUELTO', statuses: ['RESUELTO'] },
  ];
  const columns = isKanbanView && filter === 'active'
    ? kanbanColumns
    : [{ title: filterLabels[filter] ?? 'Reportes', status: '', statuses: [] as string[] }];

  const search = searchTerm.trim().toLowerCase();
  const categories = reports.reduce<NonNullable<ManagedReport['category']>[]>(
    (unique, report) => {
      const category = report.category;

      if (category && !unique.some((item) => item.id === category.id)) {
        unique.push(category);
      }

      return unique;
    },
    [],
  ).sort((a, b) => a.name.localeCompare(b.name, 'es'));

  const startOfRange = dateFrom
    ? new Date(`${dateFrom}T00:00:00`).getTime()
    : null;

  const endOfRange = dateTo
    ? new Date(`${dateTo}T23:59:59.999`).getTime()
    : null;

  const visibleReports = reports
    .filter((item) => {
      const createdAt = new Date(item.createdAt).getTime();
      const reporterEmail = item.reporter?.email ?? '';
      const isAnonymous = /^anon-.+@anonymous\.local$/i.test(reporterEmail);
      const searchableText = [
        item.title,
        item.description,
        item.address,
        item.reporter?.firstName,
        item.reporter?.lastName,
        item.reporter?.email,
      ].filter(Boolean).join(' ').toLowerCase();
      return (
        searchableText.includes(search) &&
        (!startOfRange || createdAt >= startOfRange) &&
        (!endOfRange || createdAt <= endOfRange) &&
        (!categoryFilter || item.category?.id === categoryFilter) &&
        (!modalityFilter ||
          (modalityFilter === 'anonymous' ? isAnonymous : !isAnonymous))
      );

    })
    .sort((a, b) => {
      const dateDifference = Date.parse(a.createdAt) - Date.parse(b.createdAt);
      return dateOrder === 'newest' ? -dateDifference : dateDifference;
    });

  const pendingCount = reports.filter((item) => item.status === 'PENDIENTE').length;
  const inProgressCount = reports.filter((item) => item.status === 'EN_PROCESO').length;
  const isArchivedView = filter === 'archived';

  function scrollToSection(sectionId: string) {
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
  }

  return (
    <main className={`app-shell admin-app-shell ${isAdmin ? 'superadmin-shell' : 'entity-shell'}`}>
      <header className="admin-account-header">
        <div className="admin-brand" aria-label="PuntoReporte">
          <span>Punto</span>Reporte
          <small>Gestión urbana</small>
        </div>
        <div className="admin-account-heading">
          <strong>{accountRole}</strong>
          <span>{accountEntity}</span>
        </div>
        <details className="admin-account-menu">
          <summary aria-label="Mostrar información de la cuenta">
            <span className="admin-account-avatar" aria-hidden="true">
              {accountInitials || 'U'}
            </span>
            <span className="admin-account-chevron" aria-hidden="true">⌄</span>
          </summary>
          <div className="admin-account-popover">
            <strong>{accountName}</strong>
            <span>{accountRole}</span>
            <span>{accountEntity}</span>
            <span>{signedInUser?.email}</span>
            {accountError && <span className="admin-account-error">{accountError}</span>}
            <button type="button" onClick={onLogout}>
              <span aria-hidden="true">↪</span>
              Cerrar sesión
            </button>
          </div>
        </details>
      </header>
      <div className="admin-layout">
        <aside className="admin-sidebar">
          <nav className="admin-nav" aria-label="Navegación de administración">
            {!isAdmin && (
              <>
                <button
                  type="button"
                  className={managementView === 'home' ? 'admin-nav-active' : ''}
                  onClick={() => setManagementView('home')}
                >
                  <span aria-hidden="true">⌂</span> Inicio
                </button>
                <button
                  type="button"
                  className={managementView === 'reports' && !isArchivedView ? 'admin-nav-active' : ''}
                  onClick={() => {
                    setManagementView('reports');
                    setFilter('active');
                    requestAnimationFrame(() => scrollToSection('admin-board'));
                  }}
                >
                  <span aria-hidden="true">▤</span> Bandeja de reportes
                </button>
                <button
                  type="button"
                  className={managementView === 'reports' && isArchivedView ? 'admin-nav-active' : ''}
                  onClick={() => {
                    setManagementView('reports');
                    setFilter('archived');
                    setIsKanbanView(false);
                  }}
                >
                  <span aria-hidden="true">▣</span> Archivadas
                </button>
              </>
            )}
            {isAdmin && (
              <>
                <button
                  type="button"
                  className={managementView === 'home' ? 'admin-nav-active' : ''}
                  onClick={() => setManagementView('home')}
                >
                  <span aria-hidden="true">⌂</span> Inicio
                </button>
                <button
                  type="button"
                  className={managementView === 'statistics' ? 'admin-nav-active' : ''}
                  onClick={() => setManagementView('statistics')}
                >
                  <span aria-hidden="true">▥</span> Estadísticas generales
                </button>
                <button
                  type="button"
                  className={managementView === 'users' ? 'admin-nav-active' : ''}
                  onClick={() => setManagementView('users')}
                >
                  <span aria-hidden="true">◉</span> Cuentas de funcionarios
                </button>

                <button
                  type="button"
                  className={managementView === 'requests' ? 'admin-nav-active' : ''}
                  onClick={() => setManagementView('requests')}
                >
                  <span aria-hidden="true">＋</span> Solicitudes de funcionarios
                </button>
                <button
                  type="button"
                  className={managementView === 'categories' ? 'admin-nav-active' : ''}
                  onClick={() => setManagementView('categories')}
                >
                  <span aria-hidden="true">▦</span> Categorías
                </button>
                <button
                  type="button"
                  className={managementView === 'history' ? 'admin-nav-active' : ''}
                  onClick={() => setManagementView('history')}
                >
                  <span aria-hidden="true">◷</span> Historial
                </button>
              </>
            )}
            {isEntityAdmin && (
              <button
                type="button"
                className={managementView === 'requests' ? 'admin-nav-active' : ''}
                onClick={() => setManagementView('requests')}
              >
                <span aria-hidden="true">＋</span> Solicitar funcionario
              </button>
            )}
          </nav>

        </aside>

        <section className="admin-main">
          {managementView === 'home' ? (
            <section className="management-home">
              <header className="management-home-header">
                <span className="eyebrow">
                  {isAdmin ? 'Administración general' : 'Gestión de reportes'}
                </span>
                <h1>{isAdmin ? 'Inicio del superadministrador' : 'Inicio del funcionario'}</h1>
                <p>
                  {isAdmin
                    ? 'Revisa solicitudes, consulta las cuentas y estadísticas de la plataforma.'
                    : 'Consulta y gestiona los reportes asignados a tu organismo.'}
                </p>
              </header>

              <div className="management-home-cards">
                {isAdmin ? (
                  <>
                    <button type="button" onClick={() => setManagementView('users')}>
                      <span aria-hidden="true">◉</span>
                      <strong>Cuentas de funcionarios</strong>
                      <small>Consultar cuentas por organismo y estado.</small>
                    </button>
                    <button type="button" onClick={() => setManagementView('requests')}>
                      <span aria-hidden="true">＋</span>
                      <strong>Solicitudes</strong>
                      <small>Revisar solicitudes de funcionarios.</small>
                    </button>
                    <button type="button" onClick={() => setManagementView('statistics')}>
                      <span aria-hidden="true">▥</span>
                      <strong>Estadísticas</strong>
                      <small>Ver el resumen general de reportes.</small>
                    </button>
                    <button type="button" onClick={() => setManagementView('categories')}>
                      <span aria-hidden="true">▦</span>
                      <strong>Categorías</strong>
                      <small>Administrar el catálogo de reportes.</small>
                    </button>
                    <button type="button" onClick={() => setManagementView('history')}>
                      <span aria-hidden="true">◷</span>
                      <strong>Historial</strong>
                      <small>Consultar cambios de estado en los reportes.</small>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setFilter('active');
                        setManagementView('reports');
                      }}
                    >
                      <span aria-hidden="true">▤</span>
                      <strong>Bandeja de reportes</strong>
                      <small>Consultar y gestionar reportes activos.</small>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFilter('archived');
                        setManagementView('reports');
                        setIsKanbanView(false);
                      }}
                    >
                      <span aria-hidden="true">▣</span>
                      <strong>Reportes archivados</strong>
                      <small>Consultar reportes ya archivados.</small>
                    </button>
                    {isEntityAdmin && (
                      <button type="button" onClick={() => setManagementView('requests')}>
                        <span aria-hidden="true">＋</span>
                        <strong>Solicitar funcionario</strong>
                        <small>Enviar una solicitud de acceso.</small>
                      </button>
                    )}
                  </>
                )}
              </div>
            </section>
          ) : managementView === 'requests' ? (
            <SolicitudesFuncionarios isSuperAdmin={isAdmin} />
          ) : managementView === 'categories' && isAdmin ? (
            <GestionCategorias />
          ) : managementView === 'history' && isAdmin ? (
            <ManagementHistory />
          ) : isAdmin ? (
            managementView === 'statistics' ? (
              <GeneralStatistics />
            ) : (
              <GestionUsuarios />
            )
          ) : (
            <>
              <div className="admin-page-layout">
                <div className="admin-page-content">
                  <header className="admin-header">
                    <div className="admin-page-title">
                      <span className="eyebrow">{isAdmin ? 'Administración' : 'Funcionarios'}</span>
                      <h1>Bandeja de reportes</h1>
                      <p>Organiza y sigue los reportes de la ciudad.</p>
                    </div>

                    <div className="admin-header-tools">
                      <label className="admin-search">
                        <span aria-hidden="true">⌕</span>
                        <input
                          type="search"
                          placeholder="Buscar denuncias..."
                          value={searchTerm}
                          onChange={(event) => setSearchTerm(event.target.value)}
                          aria-label="Buscar denuncias"
                        />
                      </label>
                      <div className="admin-export-actions" aria-label="Exportar denuncias">
                        <button
                          type="button"
                          aria-label="Exportar reportes a CSV"
                          title="Exportar a CSV"
                          onClick={() => exportReports('csv')}
                        >
                          <svg aria-hidden="true" viewBox="0 0 32 32" width="28" height="28">
                            <path d="M8 3h11l6 6v20H8z" fill="white" stroke="#17834b" strokeWidth="1.8" />
                            <path d="M19 3v7h6M12 15h9M12 19h9M12 23h9M17 14v10" fill="none" stroke="#17834b" strokeWidth="1.5" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          aria-label="Exportar reportes a Excel"
                          title="Exportar a Excel"
                          onClick={() => exportReports('xlsx')}
                        >
                          <svg aria-hidden="true" viewBox="0 0 32 32" width="28" height="28">
                            <rect x="8" y="3" width="18" height="26" rx="2" fill="white" stroke="#217346" strokeWidth="1.5" />
                            <path d="M18 4v24M9 12h16M9 20h16" stroke="#217346" strokeWidth="1.3" />
                            <rect x="4" y="10" width="13" height="13" rx="1.5" fill="#217346" />
                            <path d="m7.5 13 6 7m0-7-6 7" stroke="white" strokeWidth="1.8" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          aria-label="Exportar reportes a PDF"
                          title="Exportar a PDF"
                          onClick={() => exportReports('pdf')}
                        >
                          <svg aria-hidden="true" viewBox="0 0 32 32" width="28" height="28">
                            <path d="M8 3h11l6 6v20H8z" fill="white" stroke="#c62828" strokeWidth="1.8" />
                            <path d="M19 3v7h6" fill="none" stroke="#c62828" strokeWidth="1.5" />
                            <text x="10" y="21" fill="#c62828" fontSize="7" fontWeight="700">PDF</text>
                          </svg>
                        </button>
                      </div>
                    </div>
                  </header>

                  {error && <p className="error management-error">{error}</p>}

                  <section className="admin-summary" id="admin-summary" aria-label="Resumen de la vista">
                    <article className="admin-summary-card admin-summary-blue">
                      <span className="admin-summary-icon" aria-hidden="true">▤</span>
                      <div><span>Casos en esta vista</span><strong>{reports.length}</strong></div>
                    </article>
                    <article className="admin-summary-card admin-summary-amber">
                      <span className="admin-summary-icon" aria-hidden="true">◷</span>
                      <div><span>Pendientes</span><strong>{pendingCount}</strong></div>
                    </article>
                    <article className="admin-summary-card admin-summary-green">
                      <span className="admin-summary-icon" aria-hidden="true">✓</span>
                      <div><span>En proceso</span><strong>{inProgressCount}</strong></div>
                    </article>
                  </section>

                  <aside className="admin-filter-panel" aria-label="Filtros de denuncias">
                    <details open>
                      <summary className="admin-filter-heading">
                        <span aria-hidden="true">☷</span>
                        <span className="admin-filter-title">
                          <strong>Filtros</strong>
                          <small>Acotá los reportes por estado, fecha, tipo o modalidad.</small>
                        </span>
                        <span className="admin-filter-chevron" aria-hidden="true">⌄</span>
                      </summary>

                      <div className="admin-filter-fields">
                        {!isArchivedView && (
                          <label className="admin-filter-control">
                            <span>Estado</span>
                            <select value={filter} onChange={(event) => changeReportFilter(event.target.value)}>
                              <option value="active">Todas</option>
                              <option value="PENDIENTE">Pendientes</option>
                              <option value="ASIGNADO">Asignadas</option>
                              <option value="EN_REVISION">En revisión</option>
                              <option value="EN_PROCESO">En proceso</option>
                              <option value="RESUELTO">Resueltas</option>
                              <option value="RECHAZADO">Denegadas</option>
                            </select>
                          </label>
                        )}

                        <fieldset className="admin-filter-group">
                          <legend>Fecha de reporte</legend>

                          <label className="admin-filter-control">
                            <span>Desde</span>
                            <input
                              type="date"
                              value={dateFrom}
                              max={dateTo || undefined}
                              onChange={(event) => setDateFrom(event.target.value)}
                            />
                          </label>

                          <label className="admin-filter-control">
                            <span>Hasta</span>
                            <input
                              type="date"
                              value={dateTo}
                              min={dateFrom || undefined}
                              onChange={(event) => setDateTo(event.target.value)}
                            />
                          </label>

                          <label className="admin-filter-control">
                            <span>Ordenar por fecha</span>
                            <select
                              value={dateOrder}
                              onChange={(event) =>
                                setDateOrder(event.target.value === 'oldest' ? 'oldest' : 'newest')
                              }
                            >
                              <option value="newest">Más recientes</option>
                              <option value="oldest">Más antiguas</option>
                            </select>
                          </label>
                        </fieldset>

                        <label className="admin-filter-control">
                          <span>Tipo de denuncia</span>
                          <select
                            value={categoryFilter}
                            onChange={(event) => setCategoryFilter(event.target.value)}
                          >
                            <option value="">Todos los tipos</option>
                            {categories.map((category) => (
                              <option key={category.id} value={category.id}>
                                {category.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="admin-filter-control">
                          <span>Modalidad</span>
                          <select
                            value={modalityFilter}
                            onChange={(event) => setModalityFilter(event.target.value)}
                          >
                            <option value="">Todas</option>
                            <option value="identified">Identificadas</option>
                            <option value="anonymous">Anónimas</option>
                          </select>
                        </label>
                      </div>
                    </details>
                  </aside>

                  <div className="admin-results">
                    <div className="admin-board-heading" id="admin-board">
                      <div>
                        <h2>{isArchivedView ? 'Reportes archivados' : 'Flujo de trabajo'}</h2>
                        <p>{visibleReports.length} {visibleReports.length === 1 ? 'reporte visible' : 'reportes visibles'}</p>
                      </div>
                      {!isArchivedView && (
                        <button
                          className="admin-view-toggle"
                          type="button"
                          aria-pressed={isKanbanView}
                          onClick={() => {
                            if (!isKanbanView) setFilter('active');
                            setIsKanbanView(!isKanbanView);
                          }}
                        >
                          {isKanbanView ? 'Cambiar a vista lista' : 'Cambiar a vista kanban'}
                        </button>
                      )}
                    </div>

                    <section className={`admin-board ${isKanbanView && filter === 'active' ? 'admin-board-kanban' : filter === 'active' ? 'admin-board-active' : 'admin-board-single'}`}>
                      {columns.map((column) => {
                        const columnReports = column.status
                          ? visibleReports.filter((item) => column.statuses.includes(item.status))
                          : visibleReports;

                        return (
                          <div className="admin-column" key={column.title}>
                            <header className="admin-column-header">
                              <h3>{column.title}</h3>
                              <span>{columnReports.length}</span>
                            </header>

                            <div
                              className="admin-column-cards"
                              onDragOver={(event) => {
                                if (isKanbanView) event.preventDefault();
                              }}
                              onDrop={(event) => {
                                if (!isKanbanView || !column.status) return;
                                event.preventDefault();
                                const reportId = event.dataTransfer.getData('text/plain');
                                if (reportId) void moveReportToStatus(reportId, column.status);
                              }}
                            >
                              {columnReports.length === 0 ? (
                                <p className="admin-column-empty">
                                  {search ? 'No hay coincidencias.' : 'No hay denuncias aquí.'}
                                </p>
                              ) : columnReports.map((item) => (
                                <article
                                  className={`admin-report-card${isKanbanView ? ' admin-report-card-draggable' : ''}`}
                                  key={item.id}
                                  draggable={
                                    isKanbanView &&
                                    (!item.assignee || item.assignee.id === currentUserId) &&
                                    !(item.status === 'RESUELTO' && !item.assignee)
                                  }
                                  title={
                                    isKanbanView
                                      ? item.assignee && item.assignee.id !== currentUserId
                                        ? 'Solo puedes mover denuncias asignadas a tu usuario'
                                        : item.status === 'RESUELTO' && !item.assignee
                                          ? 'Esta denuncia no tiene un funcionario asignado para reabrirla'
                                          : undefined
                                      : undefined
                                  }
                                  onDragStart={(event) => {
                                    event.dataTransfer.setData('text/plain', item.id);
                                    event.dataTransfer.effectAllowed = 'move';
                                  }}
                                >
                                  <div className="admin-report-copy">
                                    <div className="admin-report-chips">
                                      <span className={`admin-status-chip admin-status-${item.status.toLowerCase()}`}>
                                        {item.status.replace(/_/g, ' ')}
                                      </span>
                                      {item.priority && (
                                        <span className={`admin-priority-chip admin-priority-${item.priority.toLowerCase()}`}>
                                          Prioridad {item.priority.toLowerCase()}
                                        </span>
                                      )}
                                    </div>
                                    <h4>{item.title}</h4>
                                    <p>{item.description}</p>
                                    <div className="admin-report-meta">
                                      <span><b aria-hidden="true">▣</b>{item.entityName || 'Organismo sin asignar'}</span>
                                      <span><b aria-hidden="true">⌖</b>{item.address || 'Ubicación sin dirección'}</span>
                                      <span><b aria-hidden="true">♙</b>{item.reporter?.firstName || item.reporter?.email || 'Ciudadano'}</span>
                                      <span>
                                        Enviado: {new Intl.DateTimeFormat('es-UY', {
                                          dateStyle: 'short',
                                          timeStyle: 'short',
                                        }).format(new Date(item.createdAt))}
                                      </span>
                                    </div>

                                    {item.latitude != null && item.longitude != null && (
                                      <a
                                        className="admin-map-link"
                                        href={`https://www.openstreetmap.org/?mlat=${item.latitude}&mlon=${item.longitude}#map=17/${item.latitude}/${item.longitude}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                      >
                                        <span aria-hidden="true">⌖</span> Ver mapa
                                      </a>
                                    )}

                                    {item.evidence?.map((photo) => (
                                      <ReportImage
                                        key={photo.id}
                                        reportId={item.id}
                                        evidenceId={photo.id}
                                      />
                                    ))}

                                    <section className="admin-report-comments" aria-label="Conversación del reporte">
                                      <strong>Conversación con el ciudadano</strong>
                                      {(item.comments ?? []).length === 0 ? (
                                        <p>Todavía no hay comentarios públicos.</p>
                                      ) : (
                                        (item.comments ?? []).map((comment) => (
                                          <article key={comment.id}>
                                            <span>
                                              {`${comment.user.firstName ?? ''} ${comment.user.lastName ?? ''}`.trim() || comment.user.email}
                                            </span>
                                            <p>{comment.content}</p>
                                          </article>
                                        ))
                                      )}
                                      <form onSubmit={(event) => {
                                        event.preventDefault();
                                        void addManagementReportComment(item.id);
                                      }}>
                                        <input
                                          value={managementCommentDrafts[item.id] ?? ''}
                                          maxLength={1000}
                                          onChange={(event) =>
                                            setManagementCommentDrafts((current) => ({
                                              ...current,
                                              [item.id]: event.target.value,
                                            }))
                                          }
                                          placeholder="Responder al ciudadano"
                                          aria-label="Responder al ciudadano"
                                        />
                                        <button
                                          type="submit"
                                          disabled={
                                            managementCommentSavingId === item.id ||
                                            !managementCommentDrafts[item.id]?.trim()
                                          }
                                        >
                                          {managementCommentSavingId === item.id ? 'Enviando…' : 'Responder'}
                                        </button>
                                      </form>
                                    </section>
                                  </div>

                                  <div className="admin-report-actions">
                                    <label className="report-assignment">
                                      <span>Asignar a</span>
                                      <select
                                        value={item.assignee?.id ?? ''}
                                        onChange={(event) => {
                                          if (event.target.value) {
                                            void assignReport(item.id, event.target.value);
                                          }
                                        }}
                                      >
                                        <option value="">Seleccionar funcionario</option>
                                        {assignableUsers.map((assignableUser) => (
                                          <option key={assignableUser.id} value={assignableUser.id}>
                                            {[assignableUser.firstName, assignableUser.lastName]
                                              .filter(Boolean)
                                              .join(' ') || assignableUser.email}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                    {!item.assignee && (
                                      <button onClick={() => takeReport(item.id)}>Tomar denuncia</button>
                                    )}
                                    {item.assignee && (
                                      <>
                                        <button className="secondary" onClick={() => changeStatus(item.id, 'EN_REVISION')}>
                                          En revisión
                                        </button>
                                        <button className="secondary" onClick={() => changeStatus(item.id, 'EN_PROCESO')}>
                                          Iniciar trabajo
                                        </button>
                                        <button onClick={() => changeStatus(item.id, 'RESUELTO')}>
                                          Marcar resuelta
                                        </button>
                                        <label className="report-rejection-reason">
                                          <span>Motivo del rechazo</span>
                                          <select
                                            value={rejectionReasonsByReport[item.id] ?? ''}
                                            disabled={isSubmittingRejectionFor === item.id}
                                            onChange={(event) => {
                                              setRejectionReasonsByReport((current) => ({
                                                ...current,
                                                [item.id]: event.target.value,
                                              }));
                                              setError((current) =>
                                                current === rejectionReasonRequiredMessage
                                                  ? ''
                                                  : current,
                                              );
                                            }}
                                          >
                                            <option value="">Seleccioná un motivo</option>
                                            {rejectionReasons.map((reason) => (
                                              <option key={reason.value} value={reason.value}>
                                                {reason.label}
                                              </option>
                                            ))}
                                          </select>
                                        </label>
                                        <button
                                          type="button"
                                          className="danger"
                                          disabled={
                                            !rejectionReasonsByReport[item.id] ||
                                            isSubmittingRejectionFor === item.id
                                          }
                                          onClick={() => changeStatus(item.id, 'RECHAZADO')}
                                        >
                                          {isSubmittingRejectionFor === item.id
                                            ? 'Rechazando...'
                                            : 'Denegar'}
                                        </button>
                                      </>
                                    )}
                                    {item.status === 'RECHAZADO' && !item.archivedAt && filter !== 'archived' && (
                                      <button className="secondary" onClick={() => archiveReport(item.id)}>
                                        Archivar
                                      </button>
                                    )}
                                  </div>
                                </article>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </section>
                  </div>
                </div>

              </div>
            </>
          )}
        </section>
      </div>

    </main>
  );
}

function App() {
  const { user, setSession, clearSession } = useAuthStore();
  const [authRoute, setAuthRoute] = useState<AuthRoute>(() =>
    getAuthRoute(),
  );
  const registering = authRoute === 'register';
  const managementLogin = authRoute === 'management-login';
  const superadminLogin = authRoute === 'superadmin-login';
  const isManagementPortal = managementLogin || superadminLogin;
  const [credentials, setCredentials] = useState({
    email: '',
    password: '',
    confirmPassword: '',
    firstName: '',
    lastName: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [reports, setReports] = useState<Report[]>([]);
  const [error, setError] = useState('');
  const [anonymousLoginLoading, setAnonymousLoginLoading] = useState(false);
  const [anonymousChallengeActive, setAnonymousChallengeActive] =
    useState(false);
  const anonymousLoginInFlightRef = useRef(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetVersion, setTurnstileResetVersion] = useState(0);
  const [menuCuentaAbierto, setMenuCuentaAbierto] = useState(false);
  const [menuCiudadanoAbierto, setMenuCiudadanoAbierto] = useState(false);
  const [actualizandoReportes, setActualizandoReportes] = useState(false);
  const [errorReportes, setErrorReportes] = useState('');
  const [vistaCiudadano, setVistaCiudadano] =
    useState<'crear' | 'reportes'>('crear');
  useEffect(() => {
    if (!menuCiudadanoAbierto) return;

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuCiudadanoAbierto(false);
      }
    }

    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [menuCiudadanoAbierto]);

  function navigateAuth(route: AuthRoute) {
    const routePaths: Record<AuthRoute, string> = {
      home: '/',
      access: '/acceso',
      login: '/login',
      register: '/registro',
      anonymous: '/anonimo',
      'management-login': '/gestion/login',
      'superadmin-login': '/superadmin/login',
    };

    window.history.pushState({}, '', routePaths[route]);
    setAuthRoute(route);
    setError('');
  }

  useEffect(() => {
    function handlePopState() {
      setAuthRoute(getAuthRoute());
      setError('');
    }

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const cargarDatos = useCallback(async () => {
    if (user?.role !== 'CIUDADANO') return;

    try {
      const response = await api.get('/denuncias');
      setReports(response.data.data.items);
      setErrorReportes('');
    } catch (loadError: unknown) {
      setErrorReportes(getApiErrorMessage(loadError, 'No se pudieron cargar los reportes.'));
    } finally {
      setActualizandoReportes(false);
    }
  }, [user?.role]);

  async function updatePublicMapConsent(id: string, publicMapConsent: boolean) {
    try {
      await api.patch(`/denuncias/${id}`, { publicMapConsent });
      setReports((current) =>
        current.map((report) =>
          report.id === id ? { ...report, publicMapConsent } : report,
        ),
      );
      setErrorReportes('');
    } catch (updateError: unknown) {
      setErrorReportes(
        getApiErrorMessage(updateError, 'No se pudo actualizar el permiso del mapa.'),
      );
    }
  }

  useEffect(() => {
    if (user?.role !== 'CIUDADANO') return;
    let active = true;

    async function fetchReports() {
      try {
        const response = await api.get('/denuncias');
        if (active) {
          setReports(response.data.data.items);
          setErrorReportes('');
        }
      } catch (loadError: unknown) {
        if (active) {
          setErrorReportes(getApiErrorMessage(loadError, 'No se pudieron cargar los reportes.'));
        }
      }
    }

    void fetchReports();
    return () => {
      active = false;
    };
  }, [user]);

  async function handleAuth(event: FormEvent) {
    event.preventDefault();

    setError('');

    if (registering && credentials.password !== credentials.confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    if (registering && !turnstileToken) {
      setError('Completá la verificación de seguridad antes de continuar.');
      return;
    }

    try {
      const payload = registering
        ? {
          email: credentials.email,
          password: credentials.password,
          firstName: credentials.firstName,
          lastName: credentials.lastName,
        }
        : {
          email: credentials.email,
          password: credentials.password,
        };

      const response = await api.post(
        registering ? '/auth/register' : '/auth/login',
        registering
          ? payload
          : {
            ...payload,
            portal: managementLogin
              ? 'gestion'
              : superadminLogin
                ? 'superadmin'
                : 'ciudadano',
          },
        registering
          ? { headers: { 'X-Turnstile-Token': turnstileToken } }
          : undefined,
      );

      setSession(response.data.data.user, response.data.data.csrfToken);
    } catch (authError: unknown) {
      setError(getApiErrorMessage(authError, 'No se pudo iniciar sesión.'));
    } finally {
      if (registering) {
        setTurnstileToken('');
        setTurnstileResetVersion((version) => version + 1);
      }
    }
  }

  async function handleAnonymousLogin(token: string) {
    if (!token || anonymousLoginInFlightRef.current) return;
    anonymousLoginInFlightRef.current = true;
    setError('');
    setAnonymousLoginLoading(true);
    try {
      const response = await api.post(
        '/auth/anonymous',
        {},
        { headers: { 'X-Turnstile-Token': token } },
      );
      setVistaCiudadano('crear');
      setAnonymousChallengeActive(false);
      setSession(response.data.data.user, response.data.data.csrfToken);
    } catch (anonymousError: unknown) {
      setError(getApiErrorMessage(anonymousError, 'No se pudo crear la sesión temporal.'));
    } finally {
      anonymousLoginInFlightRef.current = false;
      setAnonymousLoginLoading(false);
      setTurnstileToken('');
      setTurnstileResetVersion((version) => version + 1);
    }
  }

  async function handleLogout() {
    try {
      await api.post('/auth/logout');
    } finally {
      clearSession();
    }
  }

  if (!user) {
    if (authRoute === 'home') {
      return (
        <PublicHomePage
          onNavigate={navigateAuth}
          error={error}
          anonymousChallengeActive={anonymousChallengeActive}
          anonymousLoginLoading={anonymousLoginLoading}
          onAnonymousReport={() => {
            setError('');
            setAnonymousChallengeActive((active) => !active);
          }}
          onAnonymousToken={(token) => {
            if (token) void handleAnonymousLogin(token);
          }}
          turnstileResetVersion={turnstileResetVersion}
        />
      );
    }

    if (authRoute === 'access') {
      return (
        <PublicAccessPage
          onNavigate={navigateAuth}
          error={error}
          anonymousChallengeActive={anonymousChallengeActive}
          anonymousLoginLoading={anonymousLoginLoading}
          onAnonymousReport={() => {
            setError('');
            setAnonymousChallengeActive(true);
          }}
          onAnonymousToken={(token) => {
            if (token) void handleAnonymousLogin(token);
          }}
          turnstileResetVersion={turnstileResetVersion}
        />
      );
    }

    if (authRoute === 'login') {
      return (
        <PublicLoginPage
          credentials={credentials}
          onCredentialChange={(field, value) =>
            setCredentials({ ...credentials, [field]: value })
          }
          showPassword={showPassword}
          onTogglePassword={() => setShowPassword((visible) => !visible)}
          onSubmit={handleAuth}
          error={error}
          onNavigate={navigateAuth}
        />
      );
    }

    if (authRoute === 'register') {
      return (
        <PublicRegisterPage
          credentials={credentials}
          onCredentialChange={(field, value) =>
            setCredentials({ ...credentials, [field]: value })
          }
          showPassword={showPassword}
          onTogglePassword={() => setShowPassword((visible) => !visible)}
          onSubmit={handleAuth}
          error={error}
          onNavigate={navigateAuth}
          onTurnstileToken={setTurnstileToken}
          turnstileResetVersion={turnstileResetVersion}
        />
      );
    }

    return (
      <main className="app-shell auth-shell">
        <div className="auth-background" aria-hidden="true">
          <img
            className="auth-photo-image"
            src={plazaConstitucionMelo}
            alt=""
          />
          <div className="auth-photo-overlay" />
        </div>

        <div className="auth-access-stack">
          <img
            src={puntoReporteLogo}
            alt="PuntoReporte"
            className="auth-brand-logo"
          />

          <section className={`auth-panel auth-route-${authRoute}`} aria-label="Acceso a PuntoReporte">
              <a
                className="auth-home-link"
                href="/"
                onClick={(event) => {
                  event.preventDefault();
                  navigateAuth('home');
                }}
              >
                ← Volver al inicio
              </a>

              <nav
                className={`auth-route-nav ${isManagementPortal ? 'auth-route-nav-management' : ''}`}
                aria-label="Opciones de acceso"
              >
                {isManagementPortal ? (
                  <>
                    <a
                      href="/login"
                      onClick={(event) => {
                        event.preventDefault();
                        navigateAuth('login');
                      }}
                    >
                      Acceso ciudadano
                    </a>
                    <a
                      href={managementLogin ? '/superadmin/login' : '/gestion/login'}
                      onClick={(event) => {
                        event.preventDefault();
                        navigateAuth(managementLogin ? 'superadmin-login' : 'management-login');
                      }}
                    >
                      {managementLogin ? 'Acceso superadministrador' : 'Acceso funcionarios'}
                    </a>
                  </>
                ) : (
                  <>
                    <a
                      href="/login"
                      onClick={(event) => {
                        event.preventDefault();
                        navigateAuth('login');
                      }}
                    >
                      <svg className="auth-route-icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5" />
                        <path d="M10 17l5-5-5-5M15 12H4" />
                      </svg>
                      <span>Iniciar sesión</span>
                    </a>
                    <a
                      href="/registro"
                      onClick={(event) => {
                        event.preventDefault();
                        navigateAuth('register');
                      }}
                    >
                      <svg className="auth-route-icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M15 20v-1.5a4.5 4.5 0 0 0-4.5-4.5h-4A4.5 4.5 0 0 0 2 18.5V20" />
                        <circle cx="8.5" cy="6.5" r="4" />
                        <path d="M19 8v6M16 11h6" />
                      </svg>
                      <span>Crear cuenta</span>
                    </a>
                    <a
                      href="/anonimo"
                      className={authRoute === 'anonymous' ? 'active' : ''}
                      aria-current={authRoute === 'anonymous' ? 'page' : undefined}
                      onClick={(event) => {
                        event.preventDefault();
                        navigateAuth('anonymous');
                      }}
                    >
                      Entrar como anónimo
                    </a>
                  </>
                )}
              </nav>

              {!isManagementPortal && (
                <a
                  className="institutional-access-link"
                  href="/gestion/login"
                  onClick={(event) => {
                    event.preventDefault();
                    navigateAuth('management-login');
                  }}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M3 21h18M5 21V7l7-4 7 4v14M9 10h.01M15 10h.01M9 14h.01M15 14h.01M10 21v-4h4v4" />
                  </svg>
                  <span>
                    <strong>Acceso para funcionarios</strong>
                    <small>Ingresar al portal del ente público</small>
                  </span>
                  <b aria-hidden="true">→</b>
                </a>
              )}
              {!isManagementPortal && (
                <a
                  className="institutional-access-link"
                  href="/superadmin/login"
                  onClick={(event) => {
                    event.preventDefault();
                    navigateAuth('superadmin-login');
                  }}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 3 4 7v5c0 5 3.4 8 8 9 4.6-1 8-4 8-9V7l-8-4Z" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                  <span>
                    <strong>Acceso superadministrador</strong>
                    <small>Ingresar al panel independiente</small>
                  </span>
                  <b aria-hidden="true">→</b>
                </a>
              )}
              {authRoute === 'anonymous' ? (
                <div className="auth-anonymous-content">
                  <h2>Ingresar como anónimo</h2>
                  <p>
                    Podés continuar sin crear una cuenta. La sesión será temporal.
                  </p>
                  {error && <p className="error">{error}</p>}
                  <TurnstileWidget
                    action="anonymous_login"
                    onToken={setTurnstileToken}
                    resetVersion={turnstileResetVersion}
                  />
                  <button
                    type="button"
                    className="auth-submit"
                    onClick={() => void handleAnonymousLogin(turnstileToken)}
                    disabled={anonymousLoginLoading || !turnstileToken}
                  >
                    {anonymousLoginLoading ? 'Verificando...' : 'Continuar como anónimo'}
                  </button>
                  <small className="auth-helper-text">
                    Para consultar tus reportes luego, te recomendamos crear una cuenta.
                  </small>
                </div>
              ) : (
                <form className="auth-form auth-form-redesign" onSubmit={handleAuth}>
                  <span className="auth-section-label">
                    {superadminLogin
                      ? 'PANEL SUPERADMINISTRADOR'
                      : managementLogin
                        ? 'PORTAL INSTITUCIONAL'
                        : registering
                          ? 'CUENTA CIUDADANA'
                          : 'ACCESO CIUDADANO'}
                  </span>
                  <h2>
                    {registering
                      ? 'Crear cuenta'
                      : superadminLogin
                        ? 'Panel de acceso para Superadministradores'
                        : managementLogin
                          ? 'Acceso de ente público'
                          : 'Bienvenido/a'}
                  </h2>
                  <p className="auth-form-intro">
                    {superadminLogin
                      ? 'Ingresá exclusivamente con las credenciales de una cuenta superadministradora.'
                      : managementLogin
                        ? 'Ingresá con tu cuenta institucional para gestionar denuncias.'
                        : registering
                          ? ''
                          : 'Ingresá para crear y seguir tus denuncias.'}
                  </p>

                  {registering && (
                    <div className="auth-name-fields">
                      <label>
                        Nombre
                        <input
                          required
                          autoComplete="given-name"
                          placeholder="Tu nombre"
                          value={credentials.firstName}
                          onChange={(event) =>
                            setCredentials({
                              ...credentials,
                              firstName: event.target.value,
                            })
                          }
                        />
                      </label>
                      <label>
                        Apellido
                        <input
                          required
                          autoComplete="family-name"
                          placeholder="Tu apellido"
                          value={credentials.lastName}
                          onChange={(event) =>
                            setCredentials({
                              ...credentials,
                              lastName: event.target.value,
                            })
                          }
                        />
                      </label>
                    </div>
                  )}

                  <label htmlFor="auth-email">
                    <span className="auth-field-label">
                      <svg className="auth-field-icon" viewBox="0 0 24 24" aria-hidden="true">
                        <rect x="3" y="5" width="18" height="14" rx="2" />
                        <path d="m3 7 9 6 9-6" />
                      </svg>
                      Correo electrónico
                    </span>
                    <input
                      id="auth-email"
                      required
                      type="email"
                      autoComplete="email"
                      placeholder="nombre@correo.com"
                      value={credentials.email}
                      onChange={(event) =>
                        setCredentials({
                          ...credentials,
                          email: event.target.value,
                        })
                      }
                    />
                  </label>

                  <label htmlFor="auth-password">
                    <span className="auth-field-label">
                      <svg className="auth-field-icon" viewBox="0 0 24 24" aria-hidden="true">
                        <rect x="3" y="10" width="18" height="11" rx="2" />
                        <path d="M7 10V7a5 5 0 0 1 10 0v3" />
                      </svg>
                      Contraseña
                    </span>
                    <span className="password-input-wrap">
                      <input
                        id="auth-password"
                        required
                        minLength={6}
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={registering ? 'new-password' : 'current-password'}
                        placeholder="Ingresá tu contraseña"
                        value={credentials.password}
                        onChange={(event) =>
                          setCredentials({
                            ...credentials,
                            password: event.target.value,
                          })
                        }
                      />
                      <button
                        className="password-visibility-toggle"
                        type="button"
                        onClick={() => setShowPassword((visible) => !visible)}
                        aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        aria-pressed={showPassword}
                      >
                        {showPassword ? (
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                            <path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5 0 8.5 4.2 9.5 6-.4.8-1.3 2-2.6 3.2M6.2 6.2C3.9 7.6 2.7 9.7 2.5 11c.5.9 3.9 7 9.5 7 1.1 0 2.1-.2 3-.6" />
                          </svg>
                        ) : (
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                        )}
                      </button>
                    </span>
                  </label>

                  {registering && (
                    <label htmlFor="auth-confirm-password">
                      Confirmar contraseña
                      <input
                        id="auth-confirm-password"
                        required
                        minLength={6}
                        type="password"
                        autoComplete="new-password"
                        placeholder="Ingresá nuevamente tu contraseña"
                        value={credentials.confirmPassword}
                        onChange={(event) =>
                          setCredentials({
                            ...credentials,
                            confirmPassword: event.target.value,
                          })
                        }
                      />
                    </label>
                  )}

                  {error && <p className="error">{error}</p>}

                  <button type="submit" className="auth-submit">
                    {registering ? 'Crear mi cuenta' : 'Entrar'}
                  </button>
                </form>
              )}

              <p className="auth-panel-footer">
                Reportá. Informá. Mejorá.
              </p>
          </section>
        </div>
      </main>
    );
  }

  if (
    user.role === 'FUNCIONARIO' ||
    user.role === 'FUNCIONARIO_ADMINISTRADOR' ||
    user.role === 'SUPERADMINISTRADOR'
  ) {
    return (
      <ManagementDashboard
        isAdmin={user.role === 'SUPERADMINISTRADOR'}
        isEntityAdmin={user.role === 'FUNCIONARIO_ADMINISTRADOR'}
        currentUserId={user.id}
        onLogout={() => void handleLogout()}
      />
    );
  }
  return (
    <main className="app-shell ciudadano-shell">
      <nav className="ciudadano-nav">
        <div className="ciudadano-nav-logo">
          <img
            src={puntoReporteLogo}
            alt="PuntoReporte"
          />
        </div>

        <button
          type="button"
          className="ciudadano-menu-toggle"
          aria-label={menuCiudadanoAbierto ? 'Cerrar menú' : 'Abrir menú'}
          aria-expanded={menuCiudadanoAbierto}
          aria-controls="ciudadano-nav-links"
          onClick={() => setMenuCiudadanoAbierto((abierto) => !abierto)}
        >
          <svg
            className="ciudadano-menu-icon"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path className="menu-icon-line menu-icon-line-top" d="M4 6.5h16" />
            <path className="menu-icon-line menu-icon-line-middle" d="M4 12h16" />
            <path className="menu-icon-line menu-icon-line-bottom" d="M4 17.5h16" />
          </svg>
        </button>

        {menuCiudadanoAbierto && (
          <button
            type="button"
            className="ciudadano-menu-backdrop"
            aria-label="Cerrar menú"
            onClick={() => setMenuCiudadanoAbierto(false)}
          />
        )}


        <div
          className={`ciudadano-nav-links${menuCiudadanoAbierto ? ' menu-abierto' : ''}`}
          id="ciudadano-nav-links"
        >
          <button
            type="button"
            className={vistaCiudadano === 'crear' ? 'nav-activo' : ''}
            onClick={() => {
              setVistaCiudadano('crear');
              setMenuCiudadanoAbierto(false);
            }}
          >
            Crear reporte
          </button>

          <button
            type="button"
            className={vistaCiudadano === 'reportes' ? 'nav-activo' : ''}
            onClick={() => {
              setVistaCiudadano('reportes');
              setMenuCiudadanoAbierto(false);
            }}
          >
            Mis reportes
          </button>

          <div className="cuenta-menu">
            <button
              type="button"
              onClick={() => setMenuCuentaAbierto((abierto) => !abierto)}
            >
              Mi cuenta
            </button>

            {menuCuentaAbierto && (
              <div className="cuenta-dropdown">
                <span>{user.firstName || user.email}</span>

                <button
                  type="button"
                  onClick={() => {
                    setMenuCuentaAbierto(false);
                    void handleLogout();
                  }}
                >
                  Cerrar sesión
                </button>
              </div>
            )}
          </div>

        </div>
      </nav>

      <section className="dashboard">
        <header className="dashboard-header">
          <h1 className="saludo-ciudadano">
            <span className="saludo-icono" aria-hidden="true">👋</span>
            <span>Hola, {user.firstName || user.email}</span>
          </h1>
        </header>


        {vistaCiudadano === 'crear' && (
          <CrearDenuncia />
        )}

        {vistaCiudadano === 'reportes' && (
          <section className="reports-panel">
            <div className="panel-heading">
              <div>
                <h2>Mis reportes</h2>
              </div>

              <div className="reports-actions">
                <strong className="reports-count">{reports.length}</strong>                <button
                  type="button"
                  onClick={() => {
                    setActualizandoReportes(true);
                    void cargarDatos();
                  }}
                  disabled={actualizandoReportes}
                >
                  <span aria-hidden="true">⟳ </span>
                  {actualizandoReportes ? 'Actualizando...' : 'Actualizar'}
                </button>
              </div>
            </div>

            {errorReportes && <p className="error">{errorReportes}</p>}

            {reports.length === 0 ? (
              <p className="empty-state">
                Todavía no tienes reportes registrados.
              </p>
            ) : (
              reports.map((item) => (
                <article
                  className="report-item"
                  key={item.id}
                >
                  <div className="report-item-details">
                    <small className="report-identifier">
                      Identificador: {formatReportIdentifier(item.id)}
                    </small>
                    <strong>{item.title}</strong>
                    <p>{item.description}</p>
                    {item.status === 'RECHAZADO' && item.rejectionReason && (
                      <div className="report-rejection-reason">
                        <strong>Motivo del rechazo:</strong>
                        <p>{item.rejectionReason}</p>
                      </div>
                    )}
                  </div>

                  <span
                    className={`report-status report-status-${item.status.toLowerCase().replace(/_/g, '-')}`}
                  >
                    {item.status.toLowerCase().replace(/_/g, ' ')}
                  </span>
                  {item.publicMapConsent !== undefined &&
                    ['Infraestructura', 'Limpieza', 'Saneamiento'].includes(
                      item.category?.name ?? '',
                    ) && (
                    <button
                      type="button"
                      className="report-map-consent-toggle"
                      onClick={() =>
                        void updatePublicMapConsent(item.id, !item.publicMapConsent)
                      }
                    >
                      {item.publicMapConsent
                        ? 'Retirar permiso del mapa'
                        : 'Permitir publicación en el mapa'}
                    </button>
                  )}
                  <div className="report-comments">
                    <strong>Comentarios</strong>
                    {(item.comments ?? []).length === 0 ? (
                      <p>Todavía no hay comentarios públicos.</p>
                    ) : (
                      (item.comments ?? []).map((comment) => (
                        <article key={comment.id}>
                          <span>
                            {`${comment.user.firstName ?? ''} ${comment.user.lastName ?? ''}`.trim() || comment.user.email}
                          </span>
                          <p>{comment.content}</p>
                        </article>
                      ))
                    )}
                  </div>
                </article>
              ))
            )}
          </section>
        )}

        {vistaCiudadano === 'crear' && <EmergencyShortcuts />}

      </section>
    </main>
  )
}
export default App;