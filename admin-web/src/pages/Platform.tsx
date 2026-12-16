import { useState } from 'react';
import type { Tenant } from '../../../shared/types';
import { Chip, Modal } from '../components/Modal';
import { call, errMsg } from '../lib/firebase';
import { useCollection } from '../lib/hooks';

/** Área do dono do SaaS (você): cadastro e status das empresas clientes. */
export function Platform() {
  const tenants = useCollection<Tenant & { createdAtMs?: number; trialEndsAtMs?: number }>('tenants');
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const r = await call<unknown, { slug: string }>('createTenant', {
        name: form.name,
        legalName: form.legalName,
        employerId: form.employerId,
        address: form.address,
        slug: form.slug,
        plan: form.plan || 'mvp',
        brand: form.appName ? { appName: form.appName } : undefined,
        admin: { name: form.adminName, cpf: form.adminCpf, password: form.adminPassword },
      });
      alert(`Empresa criada! Código de acesso: ${r.slug}\nO administrador entra no painel com esse código, o CPF e a senha informada.`);
      setForm(null);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(t: Tenant) {
    const typed = prompt(`Excluir "${t.name}" e TODOS os seus dados (colaboradores, logins, configurações)?\nSó é permitido para empresas de teste, sem marcações de ponto.\n\nDigite o código da empresa (${t.slug}) para confirmar:`);
    if (typed === null) return;
    try {
      await call('deleteTenant', { tenantId: t.id, confirmSlug: typed.trim() }, 300000);
    } catch (err) {
      alert(errMsg(err));
    }
  }

  async function setStatus(t: Tenant, status: Tenant['status']) {
    if (!confirm(`Alterar ${t.name} para "${status}"?`)) return;
    try {
      await call('setTenantStatus', { tenantId: t.id, status });
    } catch (err) {
      alert(errMsg(err));
    }
  }

  const F = (k: string, label: string, type = 'text') => (
    <label>
      {label}
      <input type={type} value={form?.[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
    </label>
  );

  return (
    <>
      <div className="row">
        <div>
          <h2>Empresas clientes</h2>
          <p className="sub">Cada empresa tem dados isolados, marca própria e código de acesso.</p>
        </div>
        <span className="spacer" />
        <button onClick={() => setForm({})}>+ Nova empresa</button>
      </div>
      <div className="card">
        {tenants.error ? (
          <p className="error">
            Não foi possível carregar as empresas: {tenants.error}
            <br />
            Verifique se as regras do Firestore foram publicadas (firebase deploy --only firestore) e se algum bloqueador de anúncios está ativo nesta página.
          </p>
        ) : null}
        {!tenants.loading && !tenants.error && !tenants.data.length ? <p className="muted">Nenhuma empresa cadastrada ainda.</p> : null}
        <table>
          <thead>
            <tr>
              <th>Empresa</th>
              <th>Código</th>
              <th>Plano</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {[...tenants.data].sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0)).map((t) => (
              <tr key={t.id}>
                <td>
                  <strong>{t.name}</strong>
                  <div className="muted">
                    {t.legalName} · {t.employerId}
                  </div>
                </td>
                <td>{t.slug}</td>
                <td>{t.plan}</td>
                <td>
                  <Chip kind={t.status === 'active' ? 'ok' : t.status === 'trial' ? 'info' : 'bad'}>{t.status}</Chip>
                  {t.status === 'trial' && t.trialEndsAtMs ? <div className="muted">até {new Date(t.trialEndsAtMs).toLocaleDateString('pt-BR')}</div> : null}
                </td>
                <td className="row">
                  {t.status !== 'active' ? (
                    <button className="small" onClick={() => setStatus(t, 'active')}>
                      Ativar
                    </button>
                  ) : null}
                  {t.status !== 'suspended' ? (
                    <button className="danger small" onClick={() => setStatus(t, 'suspended')}>
                      Suspender
                    </button>
                  ) : null}
                  {t.status !== 'active' ? (
                    <button className="ghost small" onClick={() => remove(t)}>
                      Excluir
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {form ? (
        <Modal title="Nova empresa cliente" onClose={() => setForm(null)}>
          <div className="form">
            {F('name', 'Nome fantasia')}
            {F('legalName', 'Razão social')}
            {F('employerId', 'CNPJ (ou CPF do empregador)')}
            {F('address', 'Endereço (local de prestação)')}
            {F('slug', 'Código de acesso (opcional)')}
            {F('appName', 'Nome do app para esta empresa (opcional)')}
            {F('plan', 'Plano')}
          </div>
          <h4>Administrador do RH</h4>
          <div className="form">
            {F('adminName', 'Nome')}
            {F('adminCpf', 'CPF')}
            {F('adminPassword', 'Senha provisória (mín. 8)')}
          </div>
          {error ? <p className="error">{error}</p> : null}
          <div className="row" style={{ marginTop: 12 }}>
            <span className="spacer" />
            <button onClick={create} disabled={busy}>
              {busy ? 'Criando…' : 'Criar empresa'}
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
