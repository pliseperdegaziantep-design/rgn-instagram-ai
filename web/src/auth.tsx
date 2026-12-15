import React, { useState } from 'react';
import { api, go } from './lib';
import { Btn, Field, fieldErrors } from './ui';

export function AuthPages({ productName, path, params, onDone, registrationOpen = true }: { productName: string; path: string; params: URLSearchParams; onDone: () => void; registrationOpen?: boolean }) {
  const inviteToken = path === '/davet' || params.get('davet') === '1' ? params.get('token') : null;
  const invite = !!inviteToken;
  const canRegister = registrationOpen || invite;
  const mode = path === '/kayit' ? (canRegister ? 'register' : 'login') : path === '/sifremi-unuttum' ? 'forgot' : path === '/sifre-yenile' ? 'reset' : 'login';
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [err, setErr] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setFe({});
    setLoading(true);
    try {
      if (mode === 'register') {
        await api('/api/auth/register', { body: { ...f, invite_token: inviteToken ?? undefined } });
        if (inviteToken) {
          await api('/api/invitations/accept', { body: { token: inviteToken } });
          go('/');
        } else go('/kurulum');
        onDone();
      } else if (mode === 'login') {
        await api('/api/auth/login', { body: { email: f.email, password: f.password } });
        if (!invite) go('/');
        else go(`/davet?token=${inviteToken}`);
        onDone();
      } else if (mode === 'forgot') {
        const r = await api('/api/auth/forgot', { body: { email: f.email } });
        setInfo(r.message);
      } else {
        await api('/api/auth/reset', { body: { token: params.get('token'), password: f.password } });
        setInfo('Şifreniz güncellendi. Yeni şifrenizle giriş yapabilirsiniz.');
        setTimeout(() => go('/giris'), 1500);
      }
    } catch (e: any) {
      setErr(e.message);
      setFe(fieldErrors(e));
    } finally {
      setLoading(false);
    }
  }

  const titles = { login: 'Giriş yap', register: 'Hesap oluştur', forgot: 'Şifremi unuttum', reset: 'Yeni şifre belirle' };
  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <div className="brand">
          <div className="logo">{productName.slice(0, 1)}</div>
          {productName}
        </div>
        {invite && <div className="alert info" style={{ marginBottom: 12 }}>Ekip davetini kabul etmek için davet edilen e-postayla giriş yapın veya hesap oluşturun.</div>}
        <h1 style={{ marginBottom: 4 }}>{titles[mode]}</h1>
        <p className="muted" style={{ marginBottom: 18 }}>
          {mode === 'register' ? 'Markanızı, içeriklerinizi ve müşteri iletişiminizi tek yerden yönetin.' : mode === 'forgot' ? 'Hesabınızın e-posta adresini girin.' : mode === 'reset' ? 'En az 8 karakterli yeni bir şifre seçin.' : 'Hesabınıza devam edin.'}
        </p>
        <form className="stack" onSubmit={submit} noValidate>
          {mode === 'register' && (
            <Field label="Ad soyad" error={fe.name}>
              <input value={f.name} onChange={set('name')} autoComplete="name" required />
            </Field>
          )}
          {mode !== 'reset' && (
            <Field label="E-posta" error={fe.email}>
              <input type="email" value={f.email} onChange={set('email')} autoComplete="email" required />
            </Field>
          )}
          {mode !== 'forgot' && (
            <Field label="Şifre" error={fe.password} hint={mode !== 'login' ? 'En az 8 karakter' : undefined}>
              <input type="password" value={f.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
            </Field>
          )}
          {err && !Object.keys(fe).length && (
            <div className="alert err" role="alert">
              {err}
            </div>
          )}
          {info && <div className="alert ok">{info}</div>}
          <Btn className="btn primary" loading={loading} type="submit" style={{ justifyContent: 'center' }}>
            {titles[mode]}
          </Btn>
        </form>
        <div className="row between" style={{ marginTop: 16, fontSize: 13 }}>
          {mode === 'login' ? (
            <>
              {canRegister ? <a href={invite ? `#/kayit?davet=1&token=${inviteToken}` : '#/kayit'}>Hesap oluştur</a> : <span className="faint">Hesap davetle açılır</span>}
              <a href="#/sifremi-unuttum">Şifremi unuttum</a>
            </>
          ) : (
            <a href="#/giris">← Girişe dön</a>
          )}
        </div>
      </div>
    </div>
  );
}
