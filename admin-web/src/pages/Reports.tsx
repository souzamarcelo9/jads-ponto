import { useState } from 'react';
import { where } from 'firebase/firestore';
import { formatCpf } from '../../../shared/cpf';
import { fromMinutes } from '../../../shared/time';
import type { Employee } from '../../../shared/types';
import { call, errMsg } from '../lib/firebase';
import { downloadBlob, thisMonth, toCsv, todayIso, useCollection } from '../lib/hooks';
import { useSession, useTenantPath } from '../lib/session';
import { loadTimesheet } from '../lib/timesheet';

/** Exportações: AFD (fiscalização) e banco de horas consolidado (folha de pagamento). */
export function Reports() {
  const p = useTenantPath();
  const { claims } = useSession();
  const employees = useCollection<Employee>(p('employees'), [where('active', '==', true)]);
  const [start, setStart] = useState(`${thisMonth()}-01`);
  const [end, setEnd] = useState(todayIso());
  const [month, setMonth] = useState(thisMonth());
  const [busy, setBusy] = useState<string | null>(null);

  async function afd() {
    setBusy('afd');
    try {
      const r = await call<unknown, { fileName: string; contentBase64: string; counts: Record<string, number>; pendingSequencing: number }>('exportAfd', { start, end }, 300000);
      const bytes = Uint8Array.from(atob(r.contentBase64), (c) => c.charCodeAt(0));
      downloadBlob(bytes, r.fileName, 'text/plain;charset=iso-8859-1');
      if (r.pendingSequencing) alert(`${r.pendingSequencing} marcação(ões) ainda aguardavam NSR e ficaram de fora. Gere novamente em instantes.`);
    } catch (err) {
      alert(errMsg(err));
    } finally {
      setBusy(null);
    }
  }

  async function hoursBank() {
    if (!claims.tenantId) return;
    setBusy('bank');
    try {
      const rows: (string | number)[][] = [['Colaborador', 'CPF', 'Previstas', 'Trabalhadas', 'Saldo', 'Horas extras', 'Faltas', 'Atrasos']];
      for (const e of employees.data.sort((a, b) => a.name.localeCompare(b.name))) {
        const s = await loadTimesheet(claims.tenantId, e, month);
        rows.push([
          e.name,
          formatCpf(e.cpf),
          fromMinutes(s.totals.expectedMinutes),
          fromMinutes(s.totals.workedMinutes),
          fromMinutes(s.totals.balanceMinutes),
          fromMinutes(s.totals.overtimeMinutes),
          s.totals.absences,
          fromMinutes(s.totals.lateMinutes),
        ]);
      }
      downloadBlob(toCsv(rows), `banco-de-horas-${month}.csv`, 'text/csv');
    } catch (err) {
      alert(errMsg(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <h2>Relatórios e AFD</h2>
      <p className="sub">Arquivos para fiscalização e para a folha de pagamento.</p>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>AFD — Arquivo Fonte de Dados (Portaria 671)</h3>
        <p className="muted">Arquivo exigido pela fiscalização do trabalho, com todas as marcações originais, NSR e hash encadeado.</p>
        <div className="row">
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} style={{ maxWidth: 180 }} />
          <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} style={{ maxWidth: 180 }} />
          <button onClick={afd} disabled={!!busy}>
            {busy === 'afd' ? 'Gerando…' : 'Baixar AFD'}
          </button>
        </div>
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Banco de horas do mês (CSV para a folha)</h3>
        <div className="row">
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ maxWidth: 180 }} />
          <button onClick={hoursBank} disabled={!!busy}>
            {busy === 'bank' ? 'Calculando…' : 'Baixar CSV'}
          </button>
        </div>
        <p className="muted">Abre no Excel/Google Planilhas. Para integração automática com ERP/folha, veja o roadmap.</p>
      </div>
    </>
  );
}
