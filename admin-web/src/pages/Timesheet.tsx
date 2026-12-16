import { useEffect, useState } from 'react';
import { where } from 'firebase/firestore';
import { formatCpf } from '../../../shared/cpf';
import { fromMinutes } from '../../../shared/time';
import { OCCURRENCE_LABEL, type Employee } from '../../../shared/types';
import { Chip } from '../components/Modal';
import { brDate, downloadBlob, thisMonth, toCsv, useCollection } from '../lib/hooks';
import { useSession, useTenantPath } from '../lib/session';
import { loadTimesheet } from '../lib/timesheet';

type Sheet = Awaited<ReturnType<typeof loadTimesheet>>;
const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** Espelho de ponto (impressão/PDF pelo navegador) com status de assinatura do colaborador. */
export function Timesheet() {
  const p = useTenantPath();
  const { claims, tenant } = useSession();
  const employees = useCollection<Employee>(p('employees'), [where('active', '==', true)]);
  const [employeeId, setEmployeeId] = useState('');
  const [month, setMonth] = useState(thisMonth());
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [loading, setLoading] = useState(false);
  const employee = employees.data.find((e) => e.id === employeeId);

  useEffect(() => {
    if (!employee || !claims.tenantId) return;
    setLoading(true);
    loadTimesheet(claims.tenantId, employee, month)
      .then(setSheet)
      .finally(() => setLoading(false));
  }, [employee, month, claims.tenantId]);

  function exportCsv() {
    if (!sheet || !employee) return;
    downloadBlob(
      toCsv([
        ['Data', 'Marcações', 'Previsto', 'Trabalhado', 'Saldo', 'Ocorrências'],
        ...sheet.days.map((d) => [
          brDate(d.date),
          d.punches.map((x) => (x.source === 'adjustment' ? `${x.time}*` : x.time)).join(' '),
          fromMinutes(d.expectedMinutes),
          fromMinutes(d.workedMinutes),
          fromMinutes(d.balanceMinutes),
          d.occurrences.map((o) => OCCURRENCE_LABEL[o.type]).join(', '),
        ]),
        ['Total', '', fromMinutes(sheet.totals.expectedMinutes), fromMinutes(sheet.totals.workedMinutes), fromMinutes(sheet.totals.balanceMinutes), ''],
      ]),
      `espelho-${employee.name.replace(/\s+/g, '_')}-${month}.csv`,
      'text/csv',
    );
  }

  return (
    <>
      <h2 className="no-print">Espelho de ponto</h2>
      <p className="sub no-print">Selecione o colaborador e o mês. Use “Imprimir” para gerar PDF.</p>
      <div className="card no-print">
        <div className="row">
          <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} style={{ maxWidth: 320 }}>
            <option value="">Selecione o colaborador</option>
            {employees.data
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
          </select>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ maxWidth: 180 }} />
          <span className="spacer" />
          <button className="ghost" disabled={!sheet} onClick={exportCsv}>
            CSV
          </button>
          <button disabled={!sheet} onClick={() => window.print()}>
            Imprimir / PDF
          </button>
        </div>
      </div>
      {loading ? <p className="muted">Calculando…</p> : null}
      {sheet && employee && !loading ? (
        <div className="card">
          <div className="row">
            <div>
              <strong>{tenant?.legalName}</strong> — {tenant?.employerIdType === '1' ? 'CNPJ' : 'CPF'} {tenant?.employerId}
              <div>
                {employee.name} · CPF {formatCpf(employee.cpf)} · {employee.position ?? ''} · Admissão {employee.admissionDate ? brDate(employee.admissionDate) : '—'}
              </div>
              <div className="muted">
                Período {month.split('-').reverse().join('/')} · Escala: {sheet.schedule?.name ?? 'não definida'}
              </div>
            </div>
            <span className="spacer" />
            {sheet.signature ? (
              <Chip kind="ok">Assinado pelo colaborador em {new Date(sheet.signature.signedAtMs).toLocaleDateString('pt-BR')}</Chip>
            ) : (
              <Chip kind="warn">Aguardando assinatura do colaborador</Chip>
            )}
          </div>
          <table style={{ marginTop: 14 }}>
            <thead>
              <tr>
                <th>Dia</th>
                <th>Marcações</th>
                <th>Previsto</th>
                <th>Trabalhado</th>
                <th>Saldo</th>
                <th>Ocorrências</th>
              </tr>
            </thead>
            <tbody>
              {sheet.days.map((d) => {
                const [y, m, dd] = d.date.split('-').map(Number);
                return (
                  <tr key={d.date}>
                    <td>
                      {String(dd).padStart(2, '0')} {WEEK[new Date(y, m - 1, dd).getDay()]}
                    </td>
                    <td>
                      {d.punches.map((x) => (
                        <span key={x.id} style={{ marginRight: 8 }} title={x.source === 'adjustment' ? 'Incluída por ajuste' : ''}>
                          {x.time}
                          {x.source === 'adjustment' ? '*' : ''}
                        </span>
                      ))}
                      {d.leave ? <Chip kind="info">{d.leave}</Chip> : null}
                      {d.holiday ? <Chip kind="info">feriado</Chip> : null}
                    </td>
                    <td>{d.expectedMinutes ? fromMinutes(d.expectedMinutes) : '—'}</td>
                    <td>{fromMinutes(d.workedMinutes)}</td>
                    <td style={{ color: d.balanceMinutes < 0 ? 'var(--bad)' : undefined }}>{d.balanceMinutes ? fromMinutes(d.balanceMinutes) : ''}</td>
                    <td>
                      {d.occurrences.map((o, i) => (
                        <Chip key={i} kind={o.severity === 'critical' ? 'bad' : o.severity === 'warning' ? 'warn' : 'info'}>
                          {OCCURRENCE_LABEL[o.type]}
                        </Chip>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th colSpan={2}>Totais</th>
                <th>{fromMinutes(sheet.totals.expectedMinutes)}</th>
                <th>{fromMinutes(sheet.totals.workedMinutes)}</th>
                <th>{fromMinutes(sheet.totals.balanceMinutes)}</th>
                <th>
                  Extras {fromMinutes(sheet.totals.overtimeMinutes)} · Faltas {sheet.totals.absences} · Atrasos {fromMinutes(sheet.totals.lateMinutes)}
                </th>
              </tr>
            </tfoot>
          </table>
          <p className="muted">* marcação incluída por ajuste aprovado. Marcações originais preservadas conforme Portaria 671/2021.</p>
          <div className="row" style={{ marginTop: 40 }}>
            <div style={{ flex: 1, borderTop: '1px solid #000', textAlign: 'center', paddingTop: 4 }}>Colaborador</div>
            <div style={{ width: 60 }} />
            <div style={{ flex: 1, borderTop: '1px solid #000', textAlign: 'center', paddingTop: 4 }}>Empregador</div>
          </div>
        </div>
      ) : null}
    </>
  );
}
