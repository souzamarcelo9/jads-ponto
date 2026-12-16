import { useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { doc, updateDoc } from 'firebase/firestore';
import { formatCpf, isValidCpf } from '../../../shared/cpf';
import { METHOD_LABEL, type Employee, type PunchMethod, type Schedule, type WorkLocation } from '../../../shared/types';
import { Chip, Modal } from '../components/Modal';
import { call, db, errMsg } from '../lib/firebase';
import { brDate, useCollection } from '../lib/hooks';
import { useSession, useTenantPath } from '../lib/session';

const CHECKLIST = ['Documento com foto', 'CPF', 'Comprovante de residência', 'CTPS digital', 'ASO admissional', 'Dados bancários', 'Contrato assinado'];

type Form = Partial<Employee> & { password?: string };

export function Employees() {
  const p = useTenantPath();
  const { isAdmin, tenant } = useSession();
  const employees = useCollection<Employee>(p('employees'));
  const schedules = useCollection<Schedule>(p('schedules'));
  const locations = useCollection<WorkLocation>(p('locations'));
  const [filter, setFilter] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [badge, setBadge] = useState<{ name: string; dataUrl: string } | null>(null);
  const [checklist, setChecklist] = useState<Employee | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = useMemo(
    () =>
      employees.data
        .filter((e) => (showInactive ? true : e.active))
        .filter((e) => `${e.name} ${e.cpf} ${e.department ?? ''}`.toLowerCase().includes(filter.toLowerCase()))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [employees.data, filter, showInactive],
  );

  async function save() {
    if (!form) return;
    setError(null);
    if (!form.name || !form.cpf || !isValidCpf(form.cpf)) return setError('Informe nome e um CPF válido.');
    if (!form.id && (form.password ?? '').length < 8) return setError('Defina uma senha inicial com ao menos 8 caracteres.');
    setBusy(true);
    try {
      await call('upsertEmployee', {
        id: form.id,
        name: form.name,
        cpf: form.cpf,
        email: form.email,
        phone: form.phone,
        position: form.position,
        department: form.department,
        role: form.role ?? 'employee',
        scheduleId: form.scheduleId,
        locationIds: form.locationIds ?? [],
        admissionDate: form.admissionDate,
        allowedMethods: form.allowedMethods ?? [],
        password: form.password || undefined,
      });
      setForm(null);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(e: Employee) {
    const msg = e.active
      ? `Desligar ${e.name}? O acesso será bloqueado e a biometria facial apagada (LGPD). As marcações são mantidas pelo prazo legal.`
      : `Reativar ${e.name}?`;
    if (!confirm(msg)) return;
    try {
      await call('setEmployeeActive', { employeeId: e.id, active: !e.active });
    } catch (err) {
      alert(errMsg(err));
    }
  }

  async function resetPassword(e: Employee) {
    const pwd = prompt(`Nova senha provisória para ${e.name} (mín. 8 caracteres):`);
    if (!pwd) return;
    try {
      await call('resetEmployeePassword', { employeeId: e.id, password: pwd });
      alert('Senha redefinida. O colaborador deverá trocá-la no próximo acesso.');
    } catch (err) {
      alert(errMsg(err));
    }
  }

  async function printBadge(e: Employee) {
    if (e.badgeTokenHash && !confirm('Gerar um novo crachá invalida o anterior. Continuar?')) return;
    try {
      const { token } = await call<unknown, { token: string }>('issueBadge', { employeeId: e.id });
      setBadge({ name: e.name, dataUrl: await QRCode.toDataURL(token, { width: 400, margin: 1 }) });
    } catch (err) {
      alert(errMsg(err));
    }
  }

  async function toggleCheck(e: Employee, item: string) {
    const next = { ...(e.admissionChecklist ?? {}), [item]: !e.admissionChecklist?.[item] };
    await updateDoc(doc(db, p('employees'), e.id), { admissionChecklist: next, updatedAtMs: Date.now() });
    setChecklist({ ...e, admissionChecklist: next });
  }

  const set = (k: keyof Form, v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const toggleIn = (k: 'locationIds' | 'allowedMethods', v: string) =>
    setForm((f) => {
      const cur = new Set<string>((f?.[k] as string[] | undefined) ?? []);
      if (cur.has(v)) cur.delete(v);
      else cur.add(v);
      return { ...f, [k]: [...cur] };
    });

  return (
    <>
      <div className="row">
        <div>
          <h2>Colaboradores</h2>
          <p className="sub">Cadastro, acesso ao app, crachá QR e checklist de admissão.</p>
        </div>
        <span className="spacer" />
        {isAdmin ? <button onClick={() => setForm({ role: 'employee', locationIds: [], allowedMethods: [] })}>+ Novo colaborador</button> : null}
      </div>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <input placeholder="Buscar por nome, CPF ou setor" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ maxWidth: 360 }} />
          <label className="inline">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Mostrar desligados
          </label>
        </div>
        <table>
          <thead>
            <tr>
              <th>Nome</th>
              <th>CPF</th>
              <th>Cargo / setor</th>
              <th>Escala</th>
              <th>Recursos</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((e) => (
              <tr key={e.id}>
                <td>
                  <strong>{e.name}</strong>
                  <div className="muted">
                    {e.role !== 'employee' ? <Chip kind="info">{e.role === 'admin' ? 'Admin RH' : 'Gestor'}</Chip> : null}
                    {!e.active ? <Chip kind="bad">Desligado {e.terminationDate ? brDate(e.terminationDate) : ''}</Chip> : null}
                  </div>
                </td>
                <td>{formatCpf(e.cpf)}</td>
                <td>
                  {e.position ?? '—'}
                  <div className="muted">{e.department}</div>
                </td>
                <td>{schedules.data.find((s) => s.id === e.scheduleId)?.name ?? <Chip kind="warn">sem escala</Chip>}</td>
                <td>
                  {e.faceEnrolled ? <Chip kind="ok">facial</Chip> : null}
                  {e.badgeTokenHash ? <Chip kind="ok">crachá</Chip> : null}
                  {e.phone ? <Chip>WhatsApp</Chip> : null}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {isAdmin ? (
                    <div className="row">
                      <button className="ghost small" onClick={() => setForm({ ...e })}>
                        Editar
                      </button>
                      {e.active && tenant?.settings.features.kiosk ? (
                        <button className="ghost small" onClick={() => printBadge(e)}>
                          Crachá
                        </button>
                      ) : null}
                      <button className="ghost small" onClick={() => setChecklist(e)}>
                        Admissão
                      </button>
                      <button className="ghost small" onClick={() => resetPassword(e)}>
                        Senha
                      </button>
                      <button className={e.active ? 'danger small' : 'small'} onClick={() => toggleActive(e)}>
                        {e.active ? 'Desligar' : 'Reativar'}
                      </button>
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length ? <p className="muted">Nenhum colaborador encontrado.</p> : null}
      </div>

      {form ? (
        <Modal title={form.id ? 'Editar colaborador' : 'Novo colaborador'} onClose={() => setForm(null)}>
          <div className="form">
            <label>
              Nome completo
              <input value={form.name ?? ''} onChange={(e) => set('name', e.target.value)} />
            </label>
            <label>
              CPF
              <input value={form.cpf ?? ''} onChange={(e) => set('cpf', e.target.value)} />
            </label>
            <label>
              Celular (WhatsApp)
              <input value={form.phone ?? ''} onChange={(e) => set('phone', e.target.value)} placeholder="(11) 99999-9999" />
            </label>
            <label>
              E-mail (opcional)
              <input value={form.email ?? ''} onChange={(e) => set('email', e.target.value)} />
            </label>
            <label>
              Cargo
              <input value={form.position ?? ''} onChange={(e) => set('position', e.target.value)} />
            </label>
            <label>
              Setor
              <input value={form.department ?? ''} onChange={(e) => set('department', e.target.value)} />
            </label>
            <label>
              Data de admissão
              <input type="date" value={form.admissionDate ?? ''} onChange={(e) => set('admissionDate', e.target.value)} />
            </label>
            <label>
              Perfil
              <select value={form.role ?? 'employee'} onChange={(e) => set('role', e.target.value)}>
                <option value="employee">Colaborador</option>
                <option value="manager">Gestor (vê equipe e aprova)</option>
                <option value="admin">Administrador do RH</option>
              </select>
            </label>
            <label>
              Escala de trabalho
              <select value={form.scheduleId ?? ''} onChange={(e) => set('scheduleId', e.target.value || null)}>
                <option value="">— sem escala —</option>
                {schedules.data.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {form.id ? 'Nova senha (opcional)' : 'Senha inicial'}
              <input type="text" value={form.password ?? ''} onChange={(e) => set('password', e.target.value)} placeholder="mín. 8 caracteres" />
            </label>
          </div>
          <h4>Locais permitidos (cerca virtual)</h4>
          <div className="row">
            {locations.data.map((l) => (
              <label className="inline" key={l.id}>
                <input type="checkbox" checked={form.locationIds?.includes(l.id) ?? false} onChange={() => toggleIn('locationIds', l.id)} /> {l.name}
              </label>
            ))}
            {!locations.data.length ? <span className="muted">Nenhum local cadastrado — qualquer local é aceito.</span> : null}
          </div>
          <h4>Formas de marcação permitidas</h4>
          <p className="muted">Nenhuma marcada = todas as habilitadas para a empresa.</p>
          <div className="row">
            {(Object.keys(METHOD_LABEL) as PunchMethod[])
              .filter((m) => m !== 'web')
              .map((m) => (
                <label className="inline" key={m}>
                  <input type="checkbox" checked={form.allowedMethods?.includes(m) ?? false} onChange={() => toggleIn('allowedMethods', m)} /> {METHOD_LABEL[m]}
                </label>
              ))}
          </div>
          {error ? <p className="error">{error}</p> : null}
          <div className="row" style={{ marginTop: 16 }}>
            <span className="spacer" />
            <button className="ghost" onClick={() => setForm(null)}>
              Cancelar
            </button>
            <button onClick={save} disabled={busy}>
              {busy ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
          {!form.id ? (
            <p className="muted">
              O colaborador entra no app com o código da empresa <strong>{tenant?.slug}</strong>, o CPF e a senha inicial — e será obrigado a trocá-la.
            </p>
          ) : null}
        </Modal>
      ) : null}

      {badge ? (
        <Modal title="Crachá QR" onClose={() => setBadge(null)}>
          <div className="badge-card" style={{ width: 280, margin: '0 auto' }}>
            <strong>{tenant?.brand.appName}</strong>
            <img src={badge.dataUrl} alt="QR do crachá" />
            <div style={{ fontSize: 18, fontWeight: 700 }}>{badge.name}</div>
            <div className="muted">{tenant?.name}</div>
          </div>
          <div className="row no-print" style={{ marginTop: 14 }}>
            <span className="spacer" />
            <button onClick={() => window.print()}>Imprimir</button>
          </div>
        </Modal>
      ) : null}

      {checklist ? (
        <Modal title={`Admissão — ${checklist.name}`} onClose={() => setChecklist(null)}>
          {CHECKLIST.map((item) => (
            <label className="inline" key={item} style={{ marginBottom: 8 }}>
              <input type="checkbox" checked={!!checklist.admissionChecklist?.[item]} onChange={() => toggleCheck(checklist, item)} /> {item}
            </label>
          ))}
          <p className="muted">
            Documentos enviados ficam em armazenamento restrito (RH e o próprio colaborador). Guarde apenas o necessário (LGPD — minimização).
          </p>
        </Modal>
      ) : null}
    </>
  );
}
