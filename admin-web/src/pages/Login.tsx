import { useState } from 'react';
import { errMsg } from '../lib/firebase';
import { useSession } from '../lib/session';

export function Login() {
  const { loginEmployee, loginEmail } = useSession();
  const [platform, setPlatform] = useState(false);
  const [slug, setSlug] = useState('');
  const [cpf, setCpf] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (platform) await loginEmail(email, password);
      else await loginEmployee(slug, cpf, password);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <h2>⏱ Painel do RH</h2>
        <p className="muted" style={{ margin: 0 }}>
          {platform ? 'Acesso do administrador da plataforma.' : 'Entre com o código da empresa, seu CPF e senha.'}
        </p>
        {platform ? (
          <label>
            E-mail
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
          </label>
        ) : (
          <>
            <label>
              Código da empresa
              <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="minha-empresa" />
            </label>
            <label>
              CPF
              <input value={cpf} onChange={(e) => setCpf(e.target.value)} inputMode="numeric" autoComplete="username" />
            </label>
          </>
        )}
        <label>
          Senha
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error ? <div className="error">{error}</div> : null}
        <button disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
        <a href="#" className="muted" onClick={(e) => (e.preventDefault(), setPlatform(!platform))}>
          {platform ? 'Sou RH de uma empresa' : 'Sou administrador da plataforma'}
        </a>
      </form>
    </div>
  );
}
