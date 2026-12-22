/* ============================================================
   ISI DUA BARIS INI (Supabase > Project Settings > API Keys)
   Key: pakai "publishable" (sb_publishable_...) atau "anon".
   JANGAN pernah memakai "secret" atau "service_role" di sini.
   ============================================================ */
const SUPABASE_URL = 'https://ruyruelveyerripqvvgz.supabase.co';
const SUPABASE_KEY = 'sb_publishable_XxGlX3ifdXfyUbxHJQwskQ_mYyi3DeD';

window.KM_SERVER = (() => {
  const gagal = c => Object.assign(new Error(c), { code: c });
  const rahasia = k => {
    if (k.startsWith('sb_secret_')) return true;
    try { return JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role' } catch { return false }
  };
  const siap = SUPABASE_URL && SUPABASE_KEY && window.supabase && !rahasia(SUPABASE_KEY);
  const sb = siap ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;
  const TERTUTUP = ['budget', 'target', 'harga'];
  const langganan = [];
  let peran = null, saluran = null, keluar = false;

  const periksa = ({ data, error }) => {
    if (!error) return data;
    if (error.code === '42501') throw gagal('invalid_argument');
    if (error.code === '53100') throw gagal('quota_exceeded');
    throw gagal(error.code || 'jaringan');
  };

  async function profil() {
    const p = periksa(await sb.from('profil').select('nama,peran').maybeSingle());
    peran = p ? p.peran : null;
    return p ? { name: p.nama, role: p.peran } : null;
  }

  async function ambil(koleksi) {
    const hasil = [];
    for (let a = 0; ; a += 1000) {
      const d = periksa(await sb.from('dokumen').select('id,isi').eq('koleksi', koleksi).order('id').range(a, a + 999));
      hasil.push(...d);
      if (d.length < 1000) return hasil;
    }
  }

  // Muat ulang satu koleksi; jika koneksi putus, coba lagi dengan jeda yang makin panjang.
  async function muat(x) {
    clearTimeout(x.t);
    const n = x.n = (x.n || 0) + 1;
    try {
      const d = await ambil(x.koleksi);
      if (x.n !== n || !langganan.includes(x)) return;
      x.jeda = 0;
      x.cb({ metadata: { fromCache: false }, docs: d.map(r => ({ id: r.id, data: () => ({ ...r.isi }) })) });
    } catch (e) {
      if (x.n !== n || !langganan.includes(x)) return;
      x.jeda = Math.min((x.jeda || 1000) * 2, 30000);
      x.t = setTimeout(() => muat(x), x.jeda);
    }
  }
  const segarkan = k => langganan.filter(x => !k || x.koleksi === k).forEach(x => { clearTimeout(x.t); x.t = setTimeout(() => muat(x), 150) });

  function dengarkan() {
    if (saluran) return;
    let pernah = false;
    saluran = sb.channel('dokumen')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dokumen' }, p => segarkan(p.new?.koleksi || p.old?.koleksi))
      .subscribe(s => { if (s === 'SUBSCRIBED') { if (pernah) segarkan(); pernah = true } });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) segarkan() });
    sb.auth.onAuthStateChange(e => { if (e === 'SIGNED_OUT' && !keluar) location.reload() });
  }

  const simpan = async (koleksi, id, isi) => {
    periksa(await sb.from('dokumen').upsert({ koleksi, id, isi }));
    segarkan(koleksi);
  };

  return {
    async session() {
      if (!sb) return null;
      const { data } = await sb.auth.getSession();
      return data.session ? profil() : null;
    },
    async login(email, password) {
      if (!sb) throw gagal('config');
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw gagal(error.code === 'invalid_credentials' || error.code === 'email_not_confirmed' ? 'login'
        : error.status === 429 ? 'sering' : 'jaringan');
      const p = await profil();
      if (!p) { await sb.auth.signOut({ scope: 'local' }); throw gagal('login') }
      return p;
    },
    async logout() { keluar = true; await sb.auth.signOut({ scope: 'local' }) },
    async sandi(baru) {
      const { error } = await sb.auth.updateUser({ password: baru });
      if (error) throw gagal(error.code || 'jaringan');
    },
    db: {
      collection: koleksi => ({
        limit() { return this },
        onSnapshot(cb, onError) {
          if (peran === 'vw' && TERTUTUP.includes(koleksi)) { setTimeout(() => onError?.(gagal('permission_denied'))); return () => {} }
          const x = { koleksi, cb };
          langganan.push(x);
          dengarkan();
          muat(x);
          return () => { clearTimeout(x.t); langganan.splice(langganan.indexOf(x), 1) };
        },
        add: isi => simpan(koleksi, crypto.randomUUID(), isi)
      }),
      doc: path => {
        const [koleksi, id] = path.split('/');
        return {
          set: isi => simpan(koleksi, id, isi),
          async update(isi) {
            const ada = periksa(await sb.rpc('ubah_dokumen', { k: koleksi, i: id, p: isi }));
            segarkan(koleksi);
            if (!ada) throw gagal('not_found');
          },
          async delete() {
            periksa(await sb.from('dokumen').delete().eq('koleksi', koleksi).eq('id', id));
            segarkan(koleksi);
          }
        };
      }
    }
  };
})();
