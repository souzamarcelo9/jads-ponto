import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useSession } from './lib/session';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Employees } from './pages/Employees';
import { Punches } from './pages/Punches';
import { Timesheet } from './pages/Timesheet';
import { Occurrences } from './pages/Occurrences';
import { Requests } from './pages/Requests';
import { Schedules } from './pages/Schedules';
import { Leaves } from './pages/Leaves';
import { Payslips } from './pages/Payslips';
import { Locations } from './pages/Locations';
import { Kiosks } from './pages/Kiosks';
import { Reports } from './pages/Reports';
import { Settings } from './pages/Settings';
import { Platform } from './pages/Platform';

export function App() {
  const { loading, user, tenant, isManager, isAdmin, isSuper, logout, claims } = useSession();
  if (loading) return <div style={{ padding: 40 }}>Carregando…</div>;
  if (!user) return <Login />;
  if (!isManager && !isSuper) {
    return (
      <div className="login">
        <div className="card">
          <h2>Acesso restrito</h2>
          <p className="muted">O painel é exclusivo para RH e gestores. Colaboradores usam o aplicativo no celular.</p>
          <button onClick={logout}>Sair</button>
        </div>
      </div>
    );
  }

  const link = (to: string, label: string) => (
    <NavLink to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
      {label}
    </NavLink>
  );

  return (
    <div className="app">
      <nav className="side">
        {tenant?.brand.logoUrl ? <img src={tenant.brand.logoUrl} alt="" /> : <h1>⏱ {tenant?.brand.appName ?? 'JADS Ponto'}</h1>}
        {claims.tenantId ? (
          <>
            {link('/', 'Visão geral')}
            <div className="group">Jornada</div>
            {link('/marcacoes', 'Marcações')}
            {link('/espelho', 'Espelho de ponto')}
            {link('/ocorrencias', 'Ocorrências')}
            {link('/solicitacoes', 'Solicitações')}
            <div className="group">Pessoas</div>
            {link('/colaboradores', 'Colaboradores')}
            {link('/escalas', 'Escalas e feriados')}
            {tenant?.settings.features.leaves ? link('/ferias', 'Férias e folgas') : null}
            {tenant?.settings.features.payslips && isAdmin ? link('/holerites', 'Holerites') : null}
            {isAdmin ? (
              <>
                <div className="group">Empresa</div>
                {link('/locais', 'Locais e QR Codes')}
                {tenant?.settings.features.kiosk ? link('/quiosques', 'Quiosques') : null}
                {link('/relatorios', 'Relatórios e AFD')}
                {link('/configuracoes', 'Configurações')}
              </>
            ) : null}
          </>
        ) : null}
        {isSuper ? (
          <>
            <div className="group">Plataforma</div>
            {link('/plataforma', 'Empresas clientes')}
          </>
        ) : null}
        <div className="bottom">
          {tenant?.name}
          <br />
          <a href="#" onClick={(e) => (e.preventDefault(), logout())} style={{ color: '#cbd5e1' }}>
            Sair
          </a>
        </div>
      </nav>
      <main>
        <Routes>
          {claims.tenantId ? (
            <>
              <Route path="/" element={<Dashboard />} />
              <Route path="/marcacoes" element={<Punches />} />
              <Route path="/espelho" element={<Timesheet />} />
              <Route path="/ocorrencias" element={<Occurrences />} />
              <Route path="/solicitacoes" element={<Requests />} />
              <Route path="/colaboradores" element={<Employees />} />
              <Route path="/escalas" element={<Schedules />} />
              <Route path="/ferias" element={<Leaves />} />
              {isAdmin ? (
                <>
                  <Route path="/holerites" element={<Payslips />} />
                  <Route path="/locais" element={<Locations />} />
                  <Route path="/quiosques" element={<Kiosks />} />
                  <Route path="/relatorios" element={<Reports />} />
                  <Route path="/configuracoes" element={<Settings />} />
                </>
              ) : null}
            </>
          ) : null}
          {isSuper ? <Route path="/plataforma" element={<Platform />} /> : null}
          <Route path="*" element={<Navigate to={claims.tenantId ? '/' : '/plataforma'} replace />} />
        </Routes>
      </main>
    </div>
  );
}
