import { expect, test, type Page } from '@playwright/test';

/**
 * Humo de las pantallas nuevas contra API + web reales.
 *
 * El seed E2E crea el colegio demo sin datos académicos: estas pruebas
 * comprueban que cada pantalla se monta, pide sus datos y no cae en el banner
 * de error. Los flujos con datos se cubren en los specs de API y en el smoke
 * manual de la tanda; aquí se protege la integración de rutas y sesión.
 */
const CODIGO = process.env['E2E_DEMO_CODIGO'] ?? 'demo-dist-1';
const USUARIO = process.env['E2E_ADMIN_USUARIO'] ?? `admin@${CODIGO}`;
const PASSWORD = process.env['E2E_ADMIN_PASSWORD'] ?? 'Demo2026!';

async function entrar(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Nombre de usuario').fill(USUARIO);
  await page.getByRole('button', { name: /continuar/i }).click();
  await expect(page.getByText(/Estás entrando como/)).toBeVisible();
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: /ingresar/i }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

async function revisar(page: Page, ruta: string, titulo: string): Promise<void> {
  await page.goto(ruta);
  await expect(page.getByRole('heading', { name: titulo, exact: true })).toBeVisible();
  await expect(page.locator('.m3-banner')).toHaveCount(0);
}

test.describe('módulos nuevos', () => {
  test('el administrador abre las pantallas nuevas sin errores de API', async ({ page }) => {
    await entrar(page);

    await revisar(page, '/dashboard/academico', 'Académico');
    await revisar(page, '/dashboard/asistencia', 'Asistencia');
    await revisar(page, '/dashboard/calificaciones', 'Calificaciones');
    await revisar(page, '/dashboard/documentos', 'Documentos');
  });
});
