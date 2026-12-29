import { check, fail } from 'k6';
import http from 'k6/http';

const baseUrl = __ENV.BASE_URL || 'http://localhost:8080';

// Os pedidos de preparação têm a sua própria etiqueta, para não contarem nas medições.
export function api(method, path, { body, token, tags = { name: 'preparação' } } = {}) {
  return http.request(method, baseUrl + path, body === undefined ? null : JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    tags,
  });
}

// Pedido de preparação: se falhar, o teste não faz sentido e é interrompido.
export function must(method, path, options) {
  const res = api(method, path, options);
  if (res.status < 200 || res.status > 299) fail(`${method} ${path}: ${res.status} ${res.body}`);
  return res.body ? res.json() : null;
}

const login = (email, password) => must('POST', '/api/auth/login', { body: { email, password } }).token;

export function newUser(run, name) {
  const user = { name, email: `carga-${name}-${run}@example.com`, password: 'password123' };
  must('POST', '/api/auth/register', { body: user });
  return login(user.email, user.password);
}

// Cria uma categoria, um vendedor e os artigos a usar no teste.
export function createItems(run, count) {
  if (!__ENV.ADMIN_PASSWORD) fail('definir ADMIN_PASSWORD com a palavra-passe do administrador');
  const admin = login(__ENV.ADMIN_EMAIL || 'admin@secondhammer.local', __ENV.ADMIN_PASSWORD);
  const category = must('POST', '/api/categories', { token: admin, body: { name: `Carga ${run}` } }).id;
  const seller = newUser(run, 'vendedor');
  const items = [];
  for (let i = 0; i < count; i += 1) {
    const body = { title: `Artigo ${i} ${run}`, category, condition: 'good' };
    items.push(must('POST', '/api/items', { token: seller, body }).id);
  }
  return { admin, category, seller, items };
}

export function options(thresholds) {
  return {
    scenarios: {
      carga: {
        executor: 'constant-vus',
        vus: Number(__ENV.VUS || 50),
        duration: __ENV.DURATION || '20s',
        gracefulStop: '10s',
      },
    },
    setupTimeout: '60s',
    teardownTimeout: '90s',
    summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
    thresholds: { checks: ['rate==1'], ...thresholds },
  };
}

export { check };
