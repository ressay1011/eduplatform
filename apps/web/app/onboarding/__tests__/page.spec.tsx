/**
 * Onboarding · pasos 4 (personal) y 5 (CSV de matrículas).
 *
 * La API va mockeada: aquí se prueba la máquina de la página (render, alta con
 * la contraseña temporal, baja lógica, vista previa del CSV e importación).
 * El contrato real de la API lo cubre `matriculas.e2e.spec.ts`.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ColegioDane,
  CursoMatricula,
  EstadoOnboarding,
  ListaPersonas,
  ListaRoles,
  PersonaEmpleado,
  SedeMen,
  UsuarioListado,
} from '@eduplatform/types';

const { mockPush, mockReplace } = vi.hoisted(() => ({ mockPush: vi.fn(), mockReplace: vi.fn() }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));

vi.mock('@/lib/api', () => {
  class ApiErrorMock extends Error {
    constructor(
      readonly status: number,
      readonly code: string,
      message: string,
    ) {
      super(message);
      this.name = 'ApiError';
    }
  }
  return {
    ApiError: ApiErrorMock,
    getOnboarding: vi.fn(),
    buscarColegioDane: vi.fn(),
    cerrarSesion: vi.fn(),
    guardarColegioOnboarding: vi.fn(),
    guardarSedeOnboarding: vi.fn(),
    eliminarSedeOnboarding: vi.fn(),
    generarEstructuraOnboarding: vi.fn(),
    guardarPasoOnboarding: vi.fn(),
    finalizarOnboarding: vi.fn(),
    crearUsuario: vi.fn(),
    actualizarUsuario: vi.fn(),
    importarMatriculas: vi.fn(),
    listarCursosMatricula: vi.fn(),
    listarRoles: vi.fn(),
    obtenerSedes: vi.fn(),
    listarEmpleados: vi.fn(),
  };
});

import {
  ApiError,
  actualizarUsuario,
  buscarColegioDane,
  cerrarSesion,
  crearUsuario,
  eliminarSedeOnboarding,
  finalizarOnboarding,
  getOnboarding,
  guardarColegioOnboarding,
  guardarPasoOnboarding,
  guardarSedeOnboarding,
  importarMatriculas,
  listarCursosMatricula,
  listarEmpleados,
  listarRoles,
  obtenerSedes,
} from '@/lib/api';
import OnboardingPage from '../page';

/**
 * Año en curso: el wizard compara con él el año lectivo y las fechas de los
 * períodos. Los fixtures lo usan para no caducar el 1 de enero.
 */
const ANIO = new Date().getFullYear();

/** Fecha ISO del año en curso, con el mes y el día indicados. */
function fecha(mes: number, dia: number): string {
  return `${ANIO}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

const CURSO: CursoMatricula = {
  id: 'curso-1',
  nombre: '6° A',
  grado: 6,
  letra: 'A',
  jornada: 'MANANA',
  sedeId: 'sede-1',
  sedeNombre: 'Sede Principal',
  anioLectivoId: 'anio-1',
  anio: ANIO,
};

/** Detalle del período tal como se anuncia en el aviso flotante. */
async function detalleEnElAviso(regex: RegExp): Promise<HTMLElement> {
  const aviso = await screen.findByRole('alert');
  return within(aviso).getByText(regex);
}

function estado(paso: number): EstadoOnboarding {
  return {
    completado: false,
    paso,
    // Año del servidor: el wizard propone con este, no con el reloj del equipo.
    anioActual: ANIO,
    colegio: {
      id: 'colegio-1',
      nombre: 'I.E. Demo',
      nombreOficial: 'INSTITUCIÓN EDUCATIVA TÉCNICA DEPARTAMENTAL DEMO',
      rector: 'ANA MARÍA PÉREZ',
      nit: null,
      codigoDane: '105001001234',
      municipio: 'Plato',
      departamento: 'Magdalena',
      direccion: null,
      telefono: null,
      email: 'rectoria@demo.edu.co',
      calendario: 'A',
      jornadasMen: [],
    },
    sedes: [
      {
        id: 'sede-1',
        nombre: 'Sede Principal',
        codigoDaneSede: null,
        direccion: null,
        municipio: 'Plato',
        departamento: 'Magdalena',
        jornadas: ['MANANA'],
      },
    ],
    anioLectivo: {
      id: 'anio-1',
      anio: ANIO,
      fechaInicio: fecha(2, 2),
      fechaFin: fecha(11, 30),
    },
    periodos: [
      { numero: 1, nombre: 'Período 1', fechaInicio: fecha(2, 2), fechaFin: fecha(4, 24) },
      { numero: 2, nombre: 'Período 2', fechaInicio: fecha(4, 28), fechaFin: fecha(7, 3) },
    ],
    estructura: { grados: 1, cursos: 1 },
    personal: { total: 2 },
    estudiantes: { total: 3, matriculados: 1 },
    checklist: [],
  };
}

const EMPLEADO: PersonaEmpleado = {
  id: 'persona-1',
  nombres: 'Carlos',
  apellidos: 'Pérez',
  usuario: 'carlos@demo',
  tipoDocumento: 'CC',
  numeroDocumento: '1088123456',
  esAdmin: false,
  activo: true,
  rolId: 'rol-1',
  rolNombre: 'Docente',
  alcance: 'TODAS',
  sedes: [],
  ultimoAcceso: null,
};

const USUARIO: UsuarioListado = {
  id: 'persona-1',
  nombres: 'Carlos',
  apellidos: 'Pérez',
  usuario: 'carlos@demo',
  emailContacto: null,
  tipoDocumento: 'CC',
  numeroDocumento: '1088123456',
  esAdmin: false,
  activo: true,
  debeCambiarPassword: false,
  ultimoAcceso: null,
  permisos: [],
  rolId: 'rol-1',
  rolNombre: 'Docente',
  alcance: 'TODAS',
  sedes: [],
};

const ROLES: ListaRoles = {
  items: [
    {
      id: 'rol-1',
      nombre: 'Docente',
      descripcion: null,
      tipoPersona: 'EMPLEADO',
      esPredeterminado: true,
      activo: true,
      permisos: [],
      personas: 1,
    },
    {
      id: 'rol-2',
      nombre: 'Estudiante',
      descripcion: null,
      tipoPersona: 'ESTUDIANTE',
      esPredeterminado: true,
      activo: true,
      permisos: [],
      personas: 0,
    },
  ],
};

function personal(items: PersonaEmpleado[]): ListaPersonas<PersonaEmpleado> {
  return { items, total: items.length, page: 1, limit: 100 };
}

function renderPagina() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}>
      <OnboardingPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listarRoles).mockResolvedValue(ROLES);
  vi.mocked(obtenerSedes).mockResolvedValue([{ id: 'sede-1', nombre: 'Sede Principal' }]);
  vi.mocked(listarEmpleados).mockResolvedValue(personal([]));
  vi.mocked(listarCursosMatricula).mockResolvedValue([CURSO]);
  vi.mocked(guardarPasoOnboarding).mockResolvedValue(estado(6));
  // El paso 3 pide las sedes del MEN al abrirse: por defecto, sin sedes.
  vi.mocked(buscarColegioDane).mockResolvedValue(DANE);
});

const DANE: ColegioDane = {
  codigoDane: '147555000295',
  anio: 2025,
  // El MEN manda el nombre crudo: la página lo sanea antes de prellenar.
  nombre: 'INSTITUCION EDUCATIVA TECNICA DEPARTAMENTAL JUANA ARIAS DE BENAVIDES',
  municipio: 'Plato',
  departamento: 'Magdalena',
  direccion: 'CALLE 6A CARRERA 15 ESQUINA',
  telefono: '3001234567',
  email: 'rectoria@juanaarias.edu.co',
  calendario: 'B',
  sector: 'OFICIAL',
  caracter: 'Técnico/Academico',
  rector: 'ARMANDO JAIME DE ARCO CACERES',
  matricula: 3748,
  sedes: 7,
  jornadas: ['MANANA', 'COMPLETA', 'TARDE'],
  sedesMen: [],
};

/** Colegio recién creado: todavía no tiene código DANE guardado. */
function estadoSinCodigo(): EstadoOnboarding {
  const datos = estado(1);
  datos.colegio.codigoDane = '';
  datos.colegio.nombre = '';
  return datos;
}

describe('Onboarding · paso 1 (identidad)', () => {
  it('con dos avisos a la vez, el más nuevo queda al frente de la pila', async () => {
    const inicio = estadoSinCodigo();
    inicio.sedes = [];
    vi.mocked(getOnboarding).mockResolvedValue(inicio);
    vi.mocked(buscarColegioDane).mockResolvedValue(DANE);
    renderPagina();

    await userEvent.click(await screen.findByRole('button', { name: 'Empezar' }));
    fireEvent.change(await screen.findByLabelText('Código DANE'), {
      target: { value: '147555000295' },
    });
    // Primero el éxito del MEN; después un error de validación.
    expect(await screen.findByLabelText('Nombre')).toHaveValue('I.E.T.D. Juana Arias de Benavides');
    fireEvent.change(screen.getByLabelText('NIT (opcional)'), { target: { value: '123' } });
    await userEvent.click(screen.getByRole('button', { name: /continuar al calendario/i }));

    const avisos = [...document.querySelectorAll('.m3-toast-pila .m3-toast')];
    expect(avisos).toHaveLength(2);
    // El último del DOM se pinta encima: el error recién salido, no el éxito viejo.
    expect(avisos[0]).toHaveClass('m3-toast--exito');
    expect(avisos.at(-1)).toHaveClass('m3-toast--error');
  });

  it('no ofrece el dominio de correo como campo editable', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    renderPagina();

    expect(await screen.findByLabelText('Nombre')).toHaveValue('I.E. Demo');
    expect(screen.queryByLabelText('Dominio de correo')).toBeNull();
  });

  it('oculta el formulario hasta que hay código DANE', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estadoSinCodigo());
    renderPagina();

    expect(await screen.findByLabelText('Código DANE')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nombre')).toBeNull();
    expect(screen.queryByLabelText('Departamento')).toBeNull();
    expect(screen.queryByRole('button', { name: /continuar al calendario/i })).toBeNull();
    expect(screen.getByText('Digita los 12 dígitos del código DANE.')).toBeInTheDocument();
    // Sin código guardado, el campo recibe el foco.
    expect(screen.getByLabelText('Código DANE')).toHaveFocus();
  });

  it('no roba el foco cuando el colegio ya tiene código DANE', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    renderPagina();

    const dane = await screen.findByLabelText('Código DANE');
    expect(dane).not.toHaveFocus();
  });

  it('busca solo al llegar a los 12 dígitos, muestra el formulario y lo prellena', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estadoSinCodigo());
    vi.mocked(buscarColegioDane).mockResolvedValue(DANE);
    renderPagina();

    fireEvent.change(await screen.findByLabelText('Código DANE'), {
      target: { value: '147555000295' },
    });

    // Sin botón: el disparo es el decimosegundo dígito.
    expect(buscarColegioDane).toHaveBeenCalledWith('147555000295');
    const nombre = await screen.findByLabelText('Nombre');
    expect(nombre).toHaveValue('I.E.T.D. Juana Arias de Benavides');
    // El nombre oficial se guarda con lo que trae el MEN, pero no se pide:
    // el campo ya no existe en el formulario.
    expect(screen.queryByLabelText('Nombre oficial (documentos)')).toBeNull();
    expect(screen.getByLabelText('Departamento')).toHaveValue('Magdalena');
    expect(screen.getByLabelText('Municipio')).toHaveValue('Plato');
    expect(screen.getByLabelText('Dirección')).toHaveValue(DANE.direccion);
    expect(screen.getByText(/Datos del MEN de 2025/)).toBeInTheDocument();
  });

  it('si el código nuevo no está en el MEN, vacía los datos del anterior', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estadoSinCodigo());
    vi.mocked(buscarColegioDane).mockResolvedValueOnce(DANE);
    renderPagina();

    const dane = await screen.findByLabelText('Código DANE');
    fireEvent.change(dane, { target: { value: '147555000295' } });
    expect(await screen.findByLabelText('Nombre')).toHaveValue('I.E.T.D. Juana Arias de Benavides');

    vi.mocked(buscarColegioDane).mockRejectedValueOnce(
      new ApiError(
        404,
        'NOT_FOUND',
        'No encontramos un establecimiento educativo con ese código DANE.',
      ),
    );
    fireEvent.change(dane, { target: { value: '999999999999' } });

    expect(
      await screen.findByText('No encontramos un establecimiento educativo con ese código DANE.'),
    ).toBeInTheDocument();
    // Los datos del código anterior no pueden quedarse: se guardaría un colegio
    // con el nombre de otro.
    expect(screen.getByLabelText('Nombre')).toHaveValue('');
    expect(screen.getByLabelText('Municipio')).toHaveValue('');
    expect(screen.getByLabelText('Código DANE')).toHaveValue('999999999999');
  });

  it('guarda el paso 1 aunque todavía no haya períodos (colegio fuera del MEN)', async () => {
    const sinPeriodos = estadoSinCodigo();
    sinPeriodos.periodos = [];
    vi.mocked(getOnboarding).mockResolvedValue(sinPeriodos);
    vi.mocked(buscarColegioDane).mockRejectedValue(
      new ApiError(
        404,
        'NOT_FOUND',
        'No encontramos un establecimiento educativo con ese código DANE.',
      ),
    );
    vi.mocked(guardarColegioOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    fireEvent.change(await screen.findByLabelText('Código DANE'), {
      target: { value: '999999999999' },
    });
    fireEvent.change(await screen.findByLabelText('Nombre'), {
      target: { value: 'Colegio Rural La Esperanza' },
    });
    fireEvent.change(screen.getByLabelText('Correo del colegio'), {
      target: { value: 'rector@laesperanza.edu.co' },
    });
    fireEvent.change(screen.getByLabelText('Departamento'), { target: { value: 'Magdalena' } });
    fireEvent.change(await screen.findByLabelText('Municipio'), { target: { value: 'Plato' } });

    await userEvent.click(screen.getByRole('button', { name: /continuar al calendario/i }));

    await waitFor(() => expect(guardarColegioOnboarding).toHaveBeenCalledTimes(1));
    const enviado = vi.mocked(guardarColegioOnboarding).mock.calls[0]?.[0];
    // Sin datos del MEN no hay calendario elegido ni períodos, y la API exige
    // dos como mínimo: sin este respaldo, el guardado devolvía un 400 genérico
    // («Datos inválidos en la solicitud») y el wizard no pasaba del paso 1.
    expect(enviado?.calendario).toBe('A');
    expect(enviado?.periodos).toHaveLength(4);
    expect(enviado?.periodos[0]?.fechaInicio).toBe(`${enviado?.anioLectivo}-02-02`);
  });

  it('respeta lo escrito a mano cuando otro código tampoco existe en el MEN', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estadoSinCodigo());
    vi.mocked(buscarColegioDane).mockRejectedValue(
      new ApiError(
        404,
        'NOT_FOUND',
        'No encontramos un establecimiento educativo con ese código DANE.',
      ),
    );
    renderPagina();

    const dane = await screen.findByLabelText('Código DANE');
    fireEvent.change(dane, { target: { value: '999999999999' } });
    fireEvent.change(await screen.findByLabelText('Nombre'), {
      target: { value: 'Colegio Rural La Esperanza' },
    });
    fireEvent.change(screen.getByLabelText('Dirección'), { target: { value: 'Vereda El Prado' } });

    // El segundo código tampoco existe, pero lo de pantalla lo escribió el
    // admin: no se borra.
    fireEvent.change(dane, { target: { value: '888888888888' } });
    expect(await screen.findByLabelText('Nombre')).toHaveValue('Colegio Rural La Esperanza');
    expect(screen.getByLabelText('Dirección')).toHaveValue('Vereda El Prado');
  });

  it('al encontrar el código borra los errores que ya estaban en el formulario', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estadoSinCodigo());
    vi.mocked(buscarColegioDane).mockRejectedValueOnce(
      new ApiError(
        404,
        'NOT_FOUND',
        'No encontramos un establecimiento educativo con ese código DANE.',
      ),
    );
    renderPagina();

    const dane = await screen.findByLabelText('Código DANE');
    fireEvent.change(dane, { target: { value: '999999999999' } });
    // El formulario aparece vacío; se intenta continuar y se marcan los campos.
    expect(await screen.findByLabelText('Nombre')).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: /continuar al calendario/i }));
    expect(await screen.findByText('Escribe el nombre del colegio.')).toBeInTheDocument();

    // Ahora un código que sí existe: los datos del MEN sustituyen a los vacíos
    // y los mensajes de antes ya no describen nada.
    vi.mocked(buscarColegioDane).mockResolvedValueOnce(DANE);
    fireEvent.change(dane, { target: { value: '147555000295' } });

    expect(await screen.findByLabelText('Nombre')).toHaveValue('I.E.T.D. Juana Arias de Benavides');
    expect(screen.queryByText('Escribe el nombre del colegio.')).toBeNull();
    expect(screen.queryByText('Elige el departamento.')).toBeNull();
    expect(screen.queryByText('Elige el municipio del departamento.')).toBeNull();
  });

  it('sin departamento, el municipio está deshabilitado y no lleva mensaje', async () => {
    const vacio = estadoSinCodigo();
    vacio.colegio.departamento = '';
    vacio.colegio.municipio = '';
    vi.mocked(getOnboarding).mockResolvedValue(vacio);
    vi.mocked(buscarColegioDane).mockRejectedValue(
      new ApiError(
        404,
        'NOT_FOUND',
        'No encontramos un establecimiento educativo con ese código DANE.',
      ),
    );
    renderPagina();

    fireEvent.change(await screen.findByLabelText('Código DANE'), {
      target: { value: '999999999999' },
    });
    const municipio = await screen.findByLabelText('Municipio');
    expect(municipio).toBeDisabled();
    // El estado deshabilitado se ve en el campo: no hace falta explicarlo.
    expect(screen.queryByText(/Primero el departamento/i)).toBeNull();
    expect(screen.queryByText(/Se habilita al elegir el departamento/i)).toBeNull();

    fireEvent.change(screen.getByLabelText('Departamento'), { target: { value: 'Magdalena' } });
    expect(screen.getByLabelText('Municipio')).toBeEnabled();
  });

  it('no consulta el portal ni muestra el formulario con el código incompleto', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estadoSinCodigo());
    renderPagina();

    fireEvent.change(await screen.findByLabelText('Código DANE'), { target: { value: '123' } });

    expect(buscarColegioDane).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Nombre')).toBeNull();
  });

  it.each([
    [404, 'NOT_FOUND', 'No encontramos un establecimiento educativo con ese código DANE.'],
    [
      502,
      'BAD_GATEWAY',
      'El servicio de datos del MEN no respondió. Intenta de nuevo en unos minutos.',
    ],
  ])('muestra el formulario igual si el MEN responde %i', async (estadoHttp, codigo, mensaje) => {
    vi.mocked(getOnboarding).mockResolvedValue(estadoSinCodigo());
    vi.mocked(buscarColegioDane).mockRejectedValue(new ApiError(estadoHttp, codigo, mensaje));
    renderPagina();

    fireEvent.change(await screen.findByLabelText('Código DANE'), {
      target: { value: '999999999999' },
    });

    expect(await screen.findByText(mensaje)).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /continuar al calendario/i })).toBeInTheDocument();
  });

  it('muestra el formulario de entrada si el colegio ya tiene código guardado', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    renderPagina();

    expect(await screen.findByLabelText('Nombre')).toBeInTheDocument();
    expect(buscarColegioDane).not.toHaveBeenCalled();
  });

  it('pone el año lectivo en la misma fila que el calendario', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    const anio = await screen.findByLabelText('Año lectivo');
    expect(anio.closest('.onb-fila-calendario')).not.toBeNull();
    expect(screen.getByRole('radiogroup', { name: /calendario escolar/i })).toBeInTheDocument();
  });

  it('propone el año y los períodos del SERVIDOR, no los del reloj del equipo', async () => {
    const datos = estado(2);
    datos.anioActual = 2031; // el equipo dirá otro año: manda el del servidor
    datos.anioLectivo = null;
    datos.periodos = [];
    vi.mocked(getOnboarding).mockResolvedValue(datos);
    renderPagina();

    const anio = await screen.findByLabelText('Año lectivo');
    expect(anio).toHaveValue('2031');
    expect(Array.from(anio.querySelectorAll('option')).map((o) => o.textContent)).toEqual([
      '2030',
      '2031',
      '2032',
    ]);

    // Las fechas propuestas salen del mismo año del servidor.
    expect(await screen.findByDisplayValue('2031-02-02')).toBeInTheDocument();
  });

  it('oculta los períodos mientras no haya calendario elegido', async () => {
    const datos = estado(2);
    // Solo un colegio sin calendario llegaría así (la columna es NOT NULL).
    datos.colegio.calendario = '' as 'A';
    vi.mocked(getOnboarding).mockResolvedValue(datos);
    renderPagina();

    expect(await screen.findByLabelText('Calendario A')).toBeInTheDocument();
    expect(screen.queryByText(/Períodos académicos precargados/i)).toBeNull();

    fireEvent.click(screen.getByLabelText('Calendario B'));

    expect(screen.getByText(/Períodos académicos precargados/i)).toBeInTheDocument();
    expect(screen.getByText('Período 4')).toBeInTheDocument();
  });

  it('filtra los municipios por departamento y limpia el que no corresponde', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    renderPagina();

    const municipio = await screen.findByLabelText('Municipio');
    expect(municipio).toHaveValue('Plato');
    expect(screen.getByRole('option', { name: 'Plato' })).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Departamento'), 'Caldas');

    expect(municipio).toHaveValue('');
    expect(screen.queryByRole('option', { name: 'Plato' })).toBeNull();
    expect(screen.getByRole('option', { name: 'Manizales' })).toBeInTheDocument();
  });

  it('valida el correo antes de continuar', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    renderPagina();

    fireEvent.change(await screen.findByLabelText('Correo del colegio'), {
      target: { value: 'rectoria-sin-arroba' },
    });
    await userEvent.click(screen.getByRole('button', { name: /continuar al calendario/i }));

    expect(await screen.findByText(/Correo inválido/i)).toBeInTheDocument();
    expect(guardarColegioOnboarding).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('valida el correo y el NIT al perder el foco, sin pulsar Continuar', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    renderPagina();

    const correo = await screen.findByLabelText('Correo del colegio');
    fireEvent.change(correo, { target: { value: 'rectoria-sin-arroba' } });
    fireEvent.blur(correo);
    expect(await screen.findByText(/Correo inválido/i)).toBeInTheDocument();

    const nit = screen.getByLabelText('NIT (opcional)');
    fireEvent.change(nit, { target: { value: '123' } });
    fireEvent.blur(nit);
    expect(await screen.findByText(/NIT inválido/i)).toBeInTheDocument();
    expect(guardarColegioOnboarding).not.toHaveBeenCalled();

    // Al corregir y volver a salir, el error desaparece sin pulsar nada más.
    fireEvent.change(correo, { target: { value: 'rectoria@demo.edu.co' } });
    fireEvent.blur(correo);
    await waitFor(() => expect(screen.queryByText(/Correo inválido/i)).toBeNull());
  });

  it('manda el nombre oficial y el rector del MEN aunque no se pidan en el formulario', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    vi.mocked(guardarColegioOnboarding).mockResolvedValue(estado(3));
    renderPagina();

    await screen.findByLabelText('Nombre');
    await userEvent.click(screen.getByRole('button', { name: /continuar al calendario/i }));

    await waitFor(() => expect(guardarColegioOnboarding).toHaveBeenCalledTimes(1));
    expect(guardarColegioOnboarding).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre: 'I.E. Demo',
        nombreOficial: 'INSTITUCIÓN EDUCATIVA TÉCNICA DEPARTAMENTAL DEMO',
        rector: 'ANA MARÍA PÉREZ',
      }),
    );
  });

  it('sin nombre oficial no bloquea: el paso 1 solo pide los datos de la UI', async () => {
    const sinOficial = {
      ...estado(1),
      colegio: { ...estado(1).colegio, nombreOficial: null, rector: null },
    };
    vi.mocked(getOnboarding).mockResolvedValue(sinOficial);
    vi.mocked(guardarColegioOnboarding).mockResolvedValue(estado(3));
    renderPagina();

    await screen.findByLabelText('Nombre');
    await userEvent.click(screen.getByRole('button', { name: /continuar al calendario/i }));

    // Un colegio sin DANE (o de antes) se guarda igual: el nombre oficial y el
    // rector son un extra que llega del MEN, no un requisito del formulario.
    await waitFor(() => expect(guardarColegioOnboarding).toHaveBeenCalledTimes(1));
    expect(guardarColegioOnboarding).toHaveBeenCalledWith(
      expect.objectContaining({ nombre: 'I.E. Demo', rector: undefined }),
    );
  });

  it('«Guardar y salir» guarda el paso 1 y cierra la sesión (el panel rebota al asistente)', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    vi.mocked(guardarColegioOnboarding).mockResolvedValue(estado(1));
    vi.mocked(guardarPasoOnboarding).mockResolvedValue(estado(1));
    vi.mocked(cerrarSesion).mockResolvedValue({ cerrada: true });
    renderPagina();

    await screen.findByLabelText('Nombre');
    await userEvent.click(screen.getByRole('button', { name: /guardar y salir/i }));
    // El botón ya no guarda de una: pide confirmación.
    await userEvent.click(await screen.findByRole('button', { name: /sí, guardar y salir/i }));

    await waitFor(() => expect(guardarColegioOnboarding).toHaveBeenCalledTimes(1));
    // `GuardiaAcceso` manda de vuelta a /onboarding mientras no esté completado:
    // por eso «salir» es cerrar la sesión, no ir al panel.
    await waitFor(() => expect(cerrarSesion).toHaveBeenCalledTimes(1));
    expect(mockPush).toHaveBeenCalledWith('/login');
    expect(mockPush).not.toHaveBeenCalledWith('/dashboard');
  });

  it('«Guardar y salir» pregunta antes de guardar, y «Seguir aquí» no cierra nada', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    vi.mocked(cerrarSesion).mockResolvedValue({ cerrada: true });
    renderPagina();

    await screen.findByLabelText('Nombre');
    await userEvent.click(screen.getByRole('button', { name: /guardar y salir/i }));

    // El diálogo dice qué va a pasar y nada se manda hasta confirmar.
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('¿Seguro que deseas salir?')).toBeInTheDocument();
    expect(screen.getByText('Se cerrará la sesión.')).toBeInTheDocument();
    expect(guardarColegioOnboarding).not.toHaveBeenCalled();
    expect(cerrarSesion).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /seguir aquí/i }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(guardarColegioOnboarding).not.toHaveBeenCalled();
    expect(cerrarSesion).not.toHaveBeenCalled();
  });

  it('con el onboarding cerrado, /onboarding manda al panel sin pintar el asistente', async () => {
    vi.mocked(getOnboarding).mockResolvedValue({ ...estado(1), completado: true });
    renderPagina();

    // `replace`: el asistente no se queda en el historial.
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/dashboard'));
    expect(mockPush).not.toHaveBeenCalledWith('/dashboard');
    expect(screen.queryByLabelText('Código DANE')).toBeNull();
    expect(screen.getByText('Abriendo el panel…')).toBeInTheDocument();
  });

  it('«Guardar y salir» con errores ofrece cerrar la sesión en vez de atrapar al admin', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    vi.mocked(cerrarSesion).mockResolvedValue({ cerrada: true });
    renderPagina();

    fireEvent.change(await screen.findByLabelText('Correo del colegio'), {
      target: { value: 'malo' },
    });
    await userEvent.click(screen.getByRole('button', { name: /guardar y salir/i }));

    // El campo queda marcado, pero la salida no se bloquea: se ofrece cerrar sesión.
    expect(await screen.findByText(/Correo inválido/i)).toBeInTheDocument();
    expect(
      await screen.findByText('Paso incompleto, no se guardará y se cerrará la sesión.'),
    ).toBeInTheDocument();
    expect(guardarColegioOnboarding).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    await waitFor(() => expect(cerrarSesion).toHaveBeenCalledTimes(1));
    expect(mockPush).toHaveBeenCalledWith('/login');
  });

  it('«Guardar y salir» sin jornadas ni cursos tampoco deja al admin atrapado', async () => {
    const sinMinimos = {
      ...estado(1),
      colegio: { ...estado(1).colegio, jornadasMen: [], cursos: [] },
    };
    vi.mocked(getOnboarding).mockResolvedValue(sinMinimos);
    // El mínimo de 1 jornada y 1 curso lo exige la API: rechaza con 400.
    vi.mocked(guardarColegioOnboarding).mockRejectedValue(
      new ApiError(400, 'VALIDATION_ERROR', 'Elige al menos una jornada y un curso.'),
    );
    renderPagina();

    await screen.findByLabelText('Nombre');
    await userEvent.click(screen.getByRole('button', { name: /guardar y salir/i }));
    await userEvent.click(await screen.findByRole('button', { name: /sí, guardar y salir/i }));

    // La API rechaza el guardado (falta el mínimo): el diálogo de confirmación se
    // convierte en el aviso de salida sin guardar, sin atrapar al admin.
    expect(
      await screen.findByText('Paso incompleto, no se guardará y se cerrará la sesión.'),
    ).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('«Seguir aquí» cierra el aviso de salida y deja al admin donde estaba', async () => {
    const sinMinimos = {
      ...estado(1),
      colegio: { ...estado(1).colegio, jornadasMen: [], cursos: [] },
    };
    vi.mocked(getOnboarding).mockResolvedValue(sinMinimos);
    vi.mocked(guardarColegioOnboarding).mockRejectedValue(
      new ApiError(400, 'VALIDATION_ERROR', 'Elige al menos una jornada y un curso.'),
    );
    renderPagina();

    await screen.findByLabelText('Nombre');
    await userEvent.click(screen.getByRole('button', { name: /guardar y salir/i }));
    await userEvent.click(await screen.findByRole('button', { name: /sí, guardar y salir/i }));
    await screen.findByText('Paso incompleto, no se guardará y se cerrará la sesión.');
    await userEvent.click(screen.getByRole('button', { name: 'Seguir aquí' }));

    await waitFor(() =>
      expect(
        screen.queryByText('Paso incompleto, no se guardará y se cerrará la sesión.'),
      ).not.toBeInTheDocument(),
    );
    expect(cerrarSesion).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('valida NIT y teléfono antes de continuar', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    renderPagina();

    fireEvent.change(await screen.findByLabelText('NIT (opcional)'), { target: { value: '123' } });
    fireEvent.change(screen.getByLabelText('Teléfono'), { target: { value: '12' } });
    await userEvent.click(screen.getByRole('button', { name: /continuar al calendario/i }));

    expect(await screen.findByText(/NIT inválido/i)).toBeInTheDocument();
    expect(screen.getByText(/Teléfono inválido/i)).toBeInTheDocument();
    expect(guardarColegioOnboarding).not.toHaveBeenCalled();
  });

  it('el año lectivo solo ofrece el anterior, el actual y el próximo', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    const anio = await screen.findByLabelText('Año lectivo');
    const opciones = Array.from(anio.querySelectorAll('option')).map((o) => o.value);
    expect(opciones).toEqual([String(ANIO - 1), String(ANIO), String(ANIO + 1)]);
    expect(anio).toHaveValue(String(ANIO));
  });

  it('rechaza períodos que empiezan antes del año lectivo', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    await screen.findByLabelText('Calendario A');
    fireEvent.change(screen.getAllByLabelText('Inicio')[0]!, {
      target: { value: `${ANIO - 2}-02-02` },
    });
    await userEvent.click(screen.getByRole('button', { name: /continuar a sedes/i }));

    expect(
      await detalleEnElAviso(new RegExp(`no puede empezar antes del año lectivo`)),
    ).toBeInTheDocument();
    expect(guardarColegioOnboarding).not.toHaveBeenCalled();
  });

  it('el detalle del período aparece en el aviso flotante y marca el campo en rojo', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    await screen.findByLabelText('Calendario A');
    fireEvent.change(screen.getAllByLabelText('Inicio')[0]!, {
      target: { value: `${ANIO - 2}-02-02` },
    });
    await userEvent.click(screen.getByRole('button', { name: /continuar a sedes/i }));

    const aviso = await screen.findByRole('alert');
    expect(aviso).toHaveTextContent('Revisa el calendario y los períodos antes de continuar.');
    expect(aviso).toHaveTextContent('no puede empezar antes del año lectivo');
    // Fuera del flujo: el usuario lo ve aunque tenga la página desplazada.
    expect(aviso).toHaveClass('m3-toast', 'm3-toast--error');
    // El campo culpable queda marcado, como un TextField con error.
    const inicio = document.getElementById('onb-periodo-1-inicio')!;
    expect(inicio).toHaveClass('onb-input--error');
    expect(inicio).toHaveAttribute('aria-invalid', 'true');
    expect(document.getElementById('onb-periodo-1-fin')).not.toHaveClass('onb-input--error');
    // El mensaje vive en el aviso flotante: nada suelto bajo la lista.
    expect(document.querySelector('.onb-error')).toBeNull();
    expect(document.querySelector('.onb-aviso')).toBeNull();
  });

  it('al corregir la fecha se limpia la marca del campo', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    const inicio = (await screen.findAllByLabelText('Inicio'))[0]!;
    fireEvent.change(inicio, { target: { value: `${ANIO - 2}-02-02` } });
    await userEvent.click(screen.getByRole('button', { name: /continuar a sedes/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    fireEvent.change(inicio, { target: { value: fecha(2, 2) } });
    expect(document.getElementById('onb-periodo-1-inicio')).not.toHaveClass('onb-input--error');
    expect(document.querySelector('.onb-error')).toBeNull();
  });
  it('marca el problema y saca el aviso al elegir la fecha, sin pulsar Continuar', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    const inicio = (await screen.findAllByLabelText('Inicio'))[0]!;
    fireEvent.change(inicio, { target: { value: `${ANIO - 2}-02-02` } });

    // El campo se marca y el motivo sale en el aviso flotante al momento.
    expect(inicio).toHaveClass('onb-input--error');
    expect(inicio).toHaveAttribute('aria-invalid', 'true');
    const aviso = await screen.findByRole('alert');
    expect(aviso).toHaveTextContent('no puede empezar antes del año lectivo');
    expect(inicio).toHaveAttribute('title', expect.stringContaining('no puede empezar antes'));

    fireEvent.change(inicio, { target: { value: fecha(2, 2) } });
    expect(inicio).not.toHaveClass('onb-input--error');
    expect(document.getElementById('onb-periodo-1-inicio-error')).toBeNull();
    // El aviso que puso esta revisión se retira al quedar bien la fecha.
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('al cambiar de calendario se quita la marca roja del período', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    const inicio = (await screen.findAllByLabelText('Inicio'))[0]!;
    fireEvent.change(inicio, { target: { value: `${ANIO - 2}-02-02` } });
    await userEvent.click(screen.getByRole('button', { name: /continuar a sedes/i }));
    expect(document.getElementById('onb-periodo-1-inicio')).toHaveClass('onb-input--error');

    // Las fechas se regeneran con el calendario B: la marca anterior no aplica.
    fireEvent.click(await screen.findByLabelText('Calendario B'));

    expect(document.getElementById('onb-periodo-1-inicio')).not.toHaveClass('onb-input--error');
    expect(document.querySelector('.onb-error')).toBeNull();
  });

  it('el aviso de datos del MEN desaparece al avanzar de paso', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estadoSinCodigo());
    vi.mocked(buscarColegioDane).mockResolvedValue(DANE);
    vi.mocked(guardarColegioOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    fireEvent.change(await screen.findByLabelText('Código DANE'), {
      target: { value: '147555000295' },
    });
    expect(await screen.findByText(/Datos del MEN de 2025/)).toBeInTheDocument();
    // Los éxitos usan el mismo aviso flotante, con su tono.
    expect(document.querySelector('.m3-toast--exito')).not.toBeNull();

    await userEvent.click(screen.getByRole('button', { name: /continuar al calendario/i }));

    expect(
      await screen.findByRole('heading', { name: 'Calendario y períodos', level: 1 }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Datos del MEN de 2025/)).toBeNull();
  });

  it('volver al paso 1 con un período inválido no bloquea el avance', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    vi.mocked(guardarColegioOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    await screen.findByLabelText('Calendario A');
    fireEvent.change(screen.getAllByLabelText('Inicio')[0]!, {
      target: { value: `${ANIO - 2}-02-02` },
    });
    await userEvent.click(screen.getByRole('button', { name: /continuar a sedes/i }));
    expect(await detalleEnElAviso(/no puede empezar antes del año lectivo/)).toBeInTheDocument();
    expect(guardarColegioOnboarding).not.toHaveBeenCalled();

    // Atrás y otra vez adelante: el paso 1 no puede mandar los períodos rotos.
    await userEvent.click(screen.getByRole('button', { name: /paso anterior/i }));
    expect(await screen.findByRole('heading', { name: 'Colegio', level: 1 })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /continuar al calendario/i }));
    await waitFor(() => expect(guardarColegioOnboarding).toHaveBeenCalledTimes(1));
    const enviado = vi.mocked(guardarColegioOnboarding).mock.calls[0]?.[0];
    expect(enviado?.periodos.every((p) => p.fechaInicio >= `${ANIO}-01-01`)).toBe(true);
    expect(
      await screen.findByRole('heading', { name: 'Calendario y períodos', level: 1 }),
    ).toBeInTheDocument();
  });

  it('rechaza períodos que se cruzan o terminan antes de empezar', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    await screen.findByLabelText('Calendario A');
    // El período 2 empieza antes de que termine el 1.
    fireEvent.change(screen.getAllByLabelText('Inicio')[1]!, { target: { value: fecha(3, 1) } });
    await userEvent.click(screen.getByRole('button', { name: /continuar a sedes/i }));

    expect(await detalleEnElAviso(/se cruza con el período anterior/i)).toBeInTheDocument();
    expect(guardarColegioOnboarding).not.toHaveBeenCalled();
  });

  it('regenera las fechas de los períodos al cambiar el año lectivo', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    const anio = await screen.findByLabelText('Año lectivo');
    fireEvent.change(anio, { target: { value: String(ANIO + 1) } });

    const inicios = screen.getAllByLabelText('Inicio') as HTMLInputElement[];
    expect(inicios[0]!.value.startsWith(String(ANIO + 1))).toBe(true);
  });

  it('«Guardar y salir» en el paso 3 guarda la sede y cierra la sesión', async () => {
    const datos = estado(3);
    datos.sedes[0]!.jornadas = ['MANANA'];
    vi.mocked(getOnboarding).mockResolvedValue(datos);
    vi.mocked(guardarSedeOnboarding).mockResolvedValue(estado(3));
    vi.mocked(guardarPasoOnboarding).mockResolvedValue(estado(3));
    vi.mocked(cerrarSesion).mockResolvedValue({ cerrada: true });
    renderPagina();

    await screen.findByRole('heading', { name: 'Sedes y jornadas', level: 1 });
    await userEvent.click(screen.getByRole('button', { name: /guardar y salir/i }));
    await userEvent.click(await screen.findByRole('button', { name: /sí, guardar y salir/i }));

    await waitFor(() => expect(guardarSedeOnboarding).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(cerrarSesion).toHaveBeenCalledTimes(1));
    expect(mockPush).toHaveBeenCalledWith('/login');
  });

  it('rechaza nombre corto, departamento vacío y municipio sin elegir', async () => {
    const datos = estado(1);
    datos.colegio.departamento = '';
    vi.mocked(getOnboarding).mockResolvedValue(datos);
    renderPagina();

    fireEvent.change(await screen.findByLabelText('Nombre'), { target: { value: 'AB' } });
    await userEvent.click(screen.getByRole('button', { name: /continuar al calendario/i }));

    expect(await screen.findByText('Escribe el nombre del colegio.')).toBeInTheDocument();
    expect(screen.getByText('Elige el departamento.')).toBeInTheDocument();
    expect(screen.getByText('Elige el municipio del departamento.')).toBeInTheDocument();
    expect(guardarColegioOnboarding).not.toHaveBeenCalled();
  });

  it('borra el error del campo en cuanto se corrige', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    renderPagina();

    const correo = await screen.findByLabelText('Correo del colegio');
    fireEvent.change(correo, { target: { value: 'malo' } });
    await userEvent.click(screen.getByRole('button', { name: /continuar al calendario/i }));
    expect(await screen.findByText(/Correo inválido/i)).toBeInTheDocument();

    fireEvent.change(correo, { target: { value: 'rectoria@demo.edu.co' } });
    expect(screen.queryByText(/Correo inválido/i)).toBeNull();
  });

  it('exige las dos fechas de cada período y el orden correcto', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    await screen.findByLabelText('Calendario A');
    fireEvent.change(screen.getAllByLabelText('Fin')[0]!, { target: { value: '' } });
    await userEvent.click(screen.getByRole('button', { name: /continuar a sedes/i }));
    expect(await detalleEnElAviso(/completa las dos fechas/i)).toBeInTheDocument();

    fireEvent.change(screen.getAllByLabelText('Fin')[0]!, { target: { value: fecha(1, 5) } });
    await userEvent.click(screen.getByRole('button', { name: /continuar a sedes/i }));
    expect(await detalleEnElAviso(/el inicio debe ser anterior al fin/i)).toBeInTheDocument();
    expect(guardarColegioOnboarding).not.toHaveBeenCalled();
  });

  it('permite elegir el municipio después del departamento', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    renderPagina();

    await userEvent.selectOptions(await screen.findByLabelText('Departamento'), 'Caldas');
    await userEvent.selectOptions(screen.getByLabelText('Municipio'), 'Manizales');

    expect(screen.getByLabelText('Municipio')).toHaveValue('Manizales');
  });

  it('deja escribir las fechas de los períodos', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    const fin = (await screen.findAllByLabelText('Fin'))[0]!;
    fireEvent.change(fin, { target: { value: fecha(4, 30) } });

    expect((screen.getAllByLabelText('Fin')[0] as HTMLInputElement).value).toBe(fecha(4, 30));
  });

  it('agrega períodos hasta el tope de cuatro y no deja pasar de ahí', async () => {
    const datos = estado(2);
    datos.periodos = [
      ...datos.periodos,
      { numero: 3, nombre: 'Período 3', fechaInicio: fecha(7, 10), fechaFin: fecha(9, 30) },
    ];
    vi.mocked(getOnboarding).mockResolvedValue(datos);
    renderPagina();

    await screen.findByLabelText('Calendario A');
    expect(screen.getByText('3 de 4 · mínimo dos períodos')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /agregar período/i }));

    expect(screen.getByText('4 de 4 · mínimo dos períodos')).toBeInTheDocument();
    expect(screen.getByText('Período 4')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /agregar período/i })).toBeDisabled();
  });

  it('quita un período y renumera el resto para no dejar huecos', async () => {
    const datos = estado(2);
    datos.periodos = [
      ...datos.periodos,
      { numero: 3, nombre: 'Período 3', fechaInicio: fecha(7, 10), fechaFin: fecha(9, 30) },
    ];
    vi.mocked(getOnboarding).mockResolvedValue(datos);
    renderPagina();

    await screen.findByLabelText('Calendario A');
    await userEvent.click(screen.getByRole('button', { name: /quitar el período 2/i }));
    // Quitar pide confirmación: aún no se ha ido nada.
    expect(screen.getByText('¿Seguro que deseas quitar el Período 2?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /sí, quitar/i }));

    expect(screen.getByText('2 de 4 · mínimo dos períodos')).toBeInTheDocument();
    // El tercero pasa a ser el segundo: no quedan huecos en la numeración.
    expect(screen.queryByText('Período 3')).toBeNull();
    for (const boton of screen.getAllByRole('button', { name: /quitar el período/i })) {
      expect(boton).toBeDisabled();
    }
  });

  it('«Cancelar» en el diálogo del período lo deja donde estaba', async () => {
    const datos = estado(2);
    datos.periodos = [
      ...datos.periodos,
      { numero: 3, nombre: 'Período 3', fechaInicio: fecha(7, 10), fechaFin: fecha(9, 30) },
    ];
    vi.mocked(getOnboarding).mockResolvedValue(datos);
    renderPagina();

    await screen.findByLabelText('Calendario A');
    await userEvent.click(screen.getByRole('button', { name: /quitar el período 3/i }));
    await userEvent.click(screen.getByRole('button', { name: /cancelar/i }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Período 3')).toBeInTheDocument();
    expect(screen.getByText('3 de 4 · mínimo dos períodos')).toBeInTheDocument();
  });

  it('no vuelve a buscar si se reescribe el mismo código verificado', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    renderPagina();

    const dane = await screen.findByLabelText('Código DANE');
    fireEvent.change(dane, { target: { value: '105001001234' } });

    expect(buscarColegioDane).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Nombre')).toBeInTheDocument();
  });

  it('«Guardar y salir» sin código DANE avisa antes de cerrar', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estadoSinCodigo());
    renderPagina();

    await screen.findByLabelText('Código DANE');
    await userEvent.click(screen.getByRole('button', { name: /guardar y salir/i }));

    // Ya no sale en silencio: aparece el aviso y «Seguir aquí» no navega.
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('¿Seguro que deseas salir?')).toBeInTheDocument();
    expect(
      screen.getByText('Paso incompleto, no se guardará y se cerrará la sesión.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /seguir aquí/i }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();

    // Desde el aviso se cierra la sesión de verdad y se vuelve al login.
    await userEvent.click(screen.getByRole('button', { name: /guardar y salir/i }));
    await userEvent.click(await screen.findByRole('button', { name: /cerrar sesión/i }));

    await waitFor(() => expect(cerrarSesion).toHaveBeenCalledTimes(1));
    expect(mockPush).toHaveBeenCalledWith('/login');
    expect(guardarColegioOnboarding).not.toHaveBeenCalled();
  });

  it('«Guardar y salir» con la sede sin jornada ofrece salir sin guardarla', async () => {
    const datos = estado(3);
    datos.sedes[0]!.jornadas = [];
    vi.mocked(getOnboarding).mockResolvedValue(datos);
    renderPagina();

    await screen.findByRole('heading', { name: 'Sedes y jornadas', level: 1 });
    await userEvent.click(screen.getByRole('button', { name: /guardar y salir/i }));

    // No se guarda a medias ni se deja al admin atrapado: se ofrece cerrar sesión.
    expect(
      await screen.findByText('Paso incompleto, no se guardará y se cerrará la sesión.'),
    ).toBeInTheDocument();
    expect(guardarSedeOnboarding).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('Onboarding · paso 3 (sede por defecto)', () => {
  it('propone «Principal» con la dirección del paso 1 y las jornadas del MEN', async () => {
    const inicio = estadoSinCodigo();
    // Colegio recién creado: sin sedes todavía.
    inicio.sedes = [];
    vi.mocked(getOnboarding).mockResolvedValue(inicio);
    vi.mocked(buscarColegioDane).mockResolvedValue(DANE);
    // Lo que devuelve la API al guardar: el colegio con la dirección escrita,
    // todavía sin sedes.
    vi.mocked(guardarColegioOnboarding).mockResolvedValue({
      ...estado(3),
      sedes: [],
      colegio: { ...estado(3).colegio, direccion: DANE.direccion },
    });
    renderPagina();

    // Colegio nuevo: primero el saludo de bienvenida.
    await userEvent.click(await screen.findByRole('button', { name: 'Empezar' }));
    fireEvent.change(await screen.findByLabelText('Código DANE'), {
      target: { value: '147555000295' },
    });
    // El formulario se prellena con lo del MEN (el aviso flotante es efímero).
    expect(await screen.findByLabelText('Nombre')).toHaveValue('I.E.T.D. Juana Arias de Benavides');
    await userEvent.click(screen.getByRole('button', { name: /continuar al calendario/i }));
    await userEvent.click(await screen.findByRole('button', { name: /continuar a sedes/i }));

    expect(await screen.findByLabelText('Nombre de la sede')).toHaveValue('Principal');
    expect(screen.getByLabelText('Dirección')).toHaveValue(DANE.direccion);
    // Las jornadas que el MEN publica para el colegio vienen marcadas.
    expect(screen.getByLabelText('Mañana')).toBeChecked();
    expect(screen.getByLabelText('Completa')).toBeChecked();
    expect(screen.getByLabelText('Tarde')).toBeChecked();
    expect(screen.getByLabelText('Única')).not.toBeChecked();
    // Y quedan guardadas en el colegio, para que no se pierdan al recargar.
    expect(vi.mocked(guardarColegioOnboarding).mock.calls[0]?.[0]?.jornadasMen).toEqual([
      'MANANA',
      'COMPLETA',
      'TARDE',
    ]);
  });

  it('una sede guardada sin dirección se completa con la del colegio', async () => {
    vi.mocked(getOnboarding).mockResolvedValue({
      ...estado(3),
      colegio: { ...estado(3).colegio, direccion: 'KR 10 18 99' },
    });
    renderPagina();

    expect(await screen.findByLabelText('Nombre de la sede')).toHaveValue('Sede Principal');
    expect(screen.getByLabelText('Dirección')).toHaveValue('KR 10 18 99');
  });

  it('sin sede, propone las jornadas que el MEN dejó guardadas en el colegio', async () => {
    vi.mocked(getOnboarding).mockResolvedValue({
      ...estado(3),
      sedes: [],
      colegio: { ...estado(3).colegio, jornadasMen: ['COMPLETA', 'NOCTURNA'] },
    });
    renderPagina();

    await screen.findByLabelText('Nombre de la sede');
    expect(screen.getByLabelText('Completa')).toBeChecked();
    expect(screen.getByLabelText('Noche')).toBeChecked();
    expect(screen.getByLabelText('Mañana')).not.toBeChecked();
  });

  it('sin dirección en el paso 1 la sede queda con la dirección vacía', async () => {
    vi.mocked(getOnboarding).mockResolvedValue({
      ...estado(3),
      sedes: [],
      colegio: { ...estado(3).colegio, direccion: null },
    });
    renderPagina();

    expect(await screen.findByLabelText('Nombre de la sede')).toHaveValue('Principal');
    expect(screen.getByLabelText('Dirección')).toHaveValue('');
  });
});

describe('Onboarding · paso 3 (varias sedes)', () => {
  const SEGUNDA = {
    id: 'sede-2',
    nombre: 'Sede Norte',
    codigoDaneSede: null,
    direccion: null,
    municipio: 'Sitionuevo',
    departamento: 'Magdalena',
    jornadas: ['TARDE' as const],
  };

  it('agrega una sede: guarda la abierta y deja el formulario en blanco', async () => {
    const actual = estado(3);
    vi.mocked(getOnboarding).mockResolvedValue(actual);
    vi.mocked(guardarSedeOnboarding).mockResolvedValue({
      ...actual,
      sedes: [...actual.sedes, SEGUNDA],
    });
    renderPagina();

    await userEvent.click(await screen.findByRole('button', { name: /agregar sede/i }));

    await waitFor(() =>
      expect(guardarSedeOnboarding).toHaveBeenCalledWith(expect.objectContaining({ id: 'sede-1' })),
    );
    expect(screen.getByLabelText('Nombre de la sede')).toHaveValue('');
    // La sede nueva arranca sin dirección: lo normal es que esté en otro sitio.
    expect(screen.getByLabelText('Dirección')).toHaveValue('');
    expect(screen.getByText('Sede nueva')).toBeInTheDocument();
  });

  it('propone la ubicación del colegio y guarda la de una sede en otro municipio', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(3));
    vi.mocked(guardarSedeOnboarding).mockResolvedValue(estado(3));
    renderPagina();

    // Sede nueva: hereda la ubicación del colegio.
    await userEvent.click(await screen.findByRole('button', { name: /agregar sede/i }));
    expect(screen.getByLabelText('Departamento')).toHaveValue('Magdalena');
    expect(screen.getByLabelText('Municipio')).toHaveValue('Plato');

    // Una sede en las cercanías: otro municipio del mismo departamento.
    fireEvent.change(screen.getByLabelText('Nombre de la sede'), {
      target: { value: 'Sede Norte' },
    });
    fireEvent.change(screen.getByLabelText('Municipio'), { target: { value: 'Sitionuevo' } });
    await userEvent.click(screen.getByLabelText('Tarde'));
    await userEvent.click(screen.getByRole('button', { name: /agregar sede/i }));

    await waitFor(() =>
      expect(guardarSedeOnboarding).toHaveBeenLastCalledWith(
        expect.objectContaining({
          nombre: 'Sede Norte',
          municipio: 'Sitionuevo',
          departamento: 'Magdalena',
        }),
      ),
    );
  });

  it('al cambiar el departamento de la sede se vuelve a elegir el municipio', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(3));
    renderPagina();

    expect(await screen.findByLabelText('Municipio')).toHaveValue('Plato');
    fireEvent.change(screen.getByLabelText('Departamento'), { target: { value: 'Atlántico' } });

    expect(screen.getByLabelText('Municipio')).toHaveValue('');
  });

  it('si falta un campo, marca el error y no vacía lo escrito', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(3));
    vi.mocked(guardarSedeOnboarding).mockResolvedValue(estado(3));
    renderPagina();

    // Abre una sede nueva (guarda la actual) y marca una jornada sin nombre.
    await userEvent.click(await screen.findByRole('button', { name: /agregar sede/i }));
    await userEvent.click(await screen.findByLabelText('Tarde'));
    await userEvent.click(screen.getByRole('button', { name: /agregar sede/i }));

    expect(await screen.findByText('Escribe el nombre de la sede.')).toBeInTheDocument();
    expect(screen.getByText('Revisa los campos marcados antes de continuar.')).toBeInTheDocument();
    // Lo escrito sigue ahí: no se pierde la jornada marcada.
    expect(screen.getByLabelText('Tarde')).toBeChecked();
    expect(screen.getByLabelText('Nombre de la sede')).toHaveValue('');
  });

  it('elimina una sede solo después de confirmar', async () => {
    const actual = estado(3);
    const conDos = { ...actual, sedes: [...actual.sedes, SEGUNDA] };
    vi.mocked(getOnboarding).mockResolvedValue(conDos);
    vi.mocked(eliminarSedeOnboarding).mockResolvedValue(actual);
    renderPagina();

    // Se abre la segunda sede desde la lista.
    await userEvent.click(await screen.findByRole('button', { name: 'Sede Norte' }));
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar sede' }));
    // El primer clic solo pide confirmación.
    expect(eliminarSedeOnboarding).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: '¿Eliminar esta sede?' }));

    await waitFor(() => expect(eliminarSedeOnboarding).toHaveBeenCalledWith('sede-2'));
  });

  const SEDES_MEN: SedeMen[] = [
    {
      codigoDaneSede: '147555000295',
      nombre: 'Juana Arias de Benavides',
      jornadas: ['MANANA', 'TARDE', 'NOCTURNA'],
      zona: 'Urbana',
      departamento: 'Magdalena',
      municipio: 'Plato',
      matricula: 1703,
      esPrincipal: true,
    },
    {
      codigoDaneSede: '147555000040',
      nombre: 'San José',
      jornadas: ['MANANA', 'TARDE'],
      zona: 'Urbana',
      departamento: 'Magdalena',
      municipio: 'Plato',
      matricula: 421,
      esPrincipal: false,
    },
    {
      codigoDaneSede: '247555001067',
      nombre: 'Los Pozos',
      jornadas: ['MANANA'],
      zona: 'Rural',
      departamento: 'Magdalena',
      municipio: 'Sitionuevo',
      matricula: 47,
      esPrincipal: false,
    },
  ];

  it('si el MEN dice que hay sedes pero no llegan, reintenta y ofrece reintentar', async () => {
    const datos = estado(3);
    datos.sedes = [];
    vi.mocked(getOnboarding).mockResolvedValue(datos);
    // El establecimiento reporta 7 sedes pero el arreglo llega vacío: la consulta
    // agregada del portal se cayó (o se pasó de tiempo). Es lo que dejaba el paso
    // 3 sin propuestas al retomar el asistente.
    vi.mocked(buscarColegioDane).mockResolvedValue({ ...DANE, sedes: 7, sedesMen: [] });

    renderPagina();

    await screen.findByRole('heading', { name: 'Sedes y jornadas', level: 1 });
    // Dos intentos automáticos: el del efecto y su reintento.
    await waitFor(() => expect(buscarColegioDane).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/No pudimos traer las sedes del MEN/)).toBeInTheDocument();

    // «Reintentar» vuelve a pedirlas (y a reintentar una vez más).
    await userEvent.click(screen.getByRole('button', { name: 'reintentar' }));
    await waitFor(() => expect(buscarColegioDane).toHaveBeenCalledTimes(4));
  });

  it('trae las sedes del MEN que faltan, completa la principal y esconde el bloque', async () => {
    const actual = estado(3);
    vi.mocked(getOnboarding).mockResolvedValue(actual);
    vi.mocked(buscarColegioDane).mockResolvedValue({ ...DANE, sedesMen: [...SEDES_MEN] });

    const conPrincipalCompletada: EstadoOnboarding = {
      ...actual,
      sedes: [{ ...actual.sedes[0]!, codigoDaneSede: '147555000295' }],
    };
    const conTodo: EstadoOnboarding = {
      ...actual,
      sedes: [
        ...conPrincipalCompletada.sedes,
        {
          id: 'sede-2',
          nombre: 'San José',
          codigoDaneSede: '147555000040',
          direccion: null,
          municipio: 'Plato',
          departamento: 'Magdalena',
          jornadas: ['MANANA', 'TARDE'],
        },
        {
          id: 'sede-3',
          nombre: 'Los Pozos',
          codigoDaneSede: '247555001067',
          direccion: null,
          municipio: 'Sitionuevo',
          departamento: 'Magdalena',
          jornadas: ['MANANA'],
        },
      ],
    };
    vi.mocked(guardarSedeOnboarding)
      .mockResolvedValueOnce(actual) // el formulario abierto
      .mockResolvedValueOnce(conPrincipalCompletada) // completa la principal
      .mockResolvedValueOnce(conTodo)
      .mockResolvedValueOnce(conTodo);

    renderPagina();

    expect(await screen.findByText('El MEN reporta 3 sedes')).toBeInTheDocument();
    // La «Sede Principal» que ya existe cubre la principal del MEN: faltan 2.
    await userEvent.click(screen.getByRole('button', { name: 'Traer las 2' }));

    // 1) se guarda «Sede Principal», 2) se le pone su código DANE, 3) y 4) se crean las dos que faltan.
    await waitFor(() => expect(guardarSedeOnboarding).toHaveBeenCalledTimes(4));
    expect(guardarSedeOnboarding).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ id: 'sede-1', codigoDaneSede: '147555000295' }),
    );
    expect(guardarSedeOnboarding).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre: 'San José',
        codigoDaneSede: '147555000040',
        municipio: 'Plato',
        departamento: 'Magdalena',
      }),
    );
    expect(guardarSedeOnboarding).toHaveBeenCalledWith(
      expect.objectContaining({ nombre: 'Los Pozos', municipio: 'Sitionuevo' }),
    );
    // Nunca se crea otra «Juana Arias de Benavides»: la principal es la que ya había.
    expect(guardarSedeOnboarding).not.toHaveBeenCalledWith(
      expect.objectContaining({ nombre: 'Juana Arias de Benavides' }),
    );
    await waitFor(() =>
      expect(screen.queryByText('El MEN reporta 3 sedes')).not.toBeInTheDocument(),
    );
  });

  it('con el colegio sin sedes no duplica la principal: la crea una vez y la completa', async () => {
    // Colegio sin sedes y con las jornadas del MEN ya marcadas en el paso 1: el
    // formulario propone «Principal» con MANANA y eso es lo que se guarda.
    const vacio = {
      ...estado(3),
      sedes: [],
      colegio: { ...estado(3).colegio, jornadasMen: ['MANANA' as const] },
    };
    vi.mocked(getOnboarding).mockResolvedValue(vacio);
    vi.mocked(buscarColegioDane).mockResolvedValue({ ...DANE, sedesMen: [...SEDES_MEN] });

    const conPrincipal: EstadoOnboarding = {
      ...vacio,
      sedes: [
        {
          id: 'sede-1',
          nombre: 'Principal',
          codigoDaneSede: null,
          direccion: 'CALLE 6A CARRERA 15 ESQUINA',
          municipio: 'Plato',
          departamento: 'Magdalena',
          jornadas: ['MANANA'],
        },
      ],
    };
    const conPrincipalCompletada: EstadoOnboarding = {
      ...vacio,
      sedes: [{ ...conPrincipal.sedes[0]!, codigoDaneSede: '147555000295' }],
    };
    const conTodo: EstadoOnboarding = {
      ...vacio,
      sedes: [
        ...conPrincipalCompletada.sedes,
        {
          id: 'sede-2',
          nombre: 'San José',
          codigoDaneSede: '147555000040',
          direccion: null,
          municipio: 'Plato',
          departamento: 'Magdalena',
          jornadas: ['MANANA', 'TARDE'],
        },
        {
          id: 'sede-3',
          nombre: 'Los Pozos',
          codigoDaneSede: '247555001067',
          direccion: null,
          municipio: 'Sitionuevo',
          departamento: 'Magdalena',
          jornadas: ['MANANA'],
        },
      ],
    };
    vi.mocked(guardarSedeOnboarding)
      .mockResolvedValueOnce(conPrincipal) // guarda «Principal» (estaba sin guardar)
      .mockResolvedValueOnce(conPrincipalCompletada) // la completa con su DANE
      .mockResolvedValueOnce(conTodo)
      .mockResolvedValueOnce(conTodo);

    renderPagina();

    expect(await screen.findByText('El MEN reporta 3 sedes')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Traer las 3' }));

    await waitFor(() => expect(guardarSedeOnboarding).toHaveBeenCalledTimes(4));
    // El bug: antes se contaba «falta» la principal porque aún no estaba guardada
    // y se creaba una «Juana Arias de Benavides» además de «Principal».
    expect(guardarSedeOnboarding).not.toHaveBeenCalledWith(
      expect.objectContaining({ nombre: 'Juana Arias de Benavides' }),
    );
    expect(guardarSedeOnboarding).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ id: 'sede-1', codigoDaneSede: '147555000295' }),
    );
  });

  it('con una sola sede, eliminar está deshabilitado', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(3));
    renderPagina();

    const borrar = await screen.findByRole('button', { name: 'Eliminar sede' });
    expect(borrar).toBeDisabled();
    expect(borrar).toHaveAttribute('title', 'El colegio necesita al menos una sede');
  });
});

describe('Onboarding · paso 2 (calendario)', () => {
  it('el selector de fechas no ofrece años fuera del lectivo', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    renderPagina();

    const inicio = (await screen.findAllByLabelText('Inicio'))[0]!;
    expect(inicio).toHaveAttribute('min', `${ANIO}-01-01`);
    expect(inicio).toHaveAttribute('max', `${ANIO + 1}-12-31`);
    const fin = screen.getAllByLabelText('Fin')[0]!;
    expect(fin).toHaveAttribute('min', `${ANIO}-01-01`);
    expect(fin).toHaveAttribute('max', `${ANIO + 1}-12-31`);
  });

  it('avanza a sedes y un refresco con paso 2 no lo devuelve atrás', async () => {
    // La API marca onboarding_paso = 2 al guardar la identidad Y el calendario
    // (es el mismo endpoint). Si el wizard se dejara arrastrar por ese valor en
    // cada refresco, el guardado del paso 2 devolvería al usuario al paso 2
    // justo después de pulsar «Continuar» (y a veces sí, a veces no, según el
    // orden de los renders).
    vi.mocked(getOnboarding).mockResolvedValue(estado(2));
    vi.mocked(guardarColegioOnboarding).mockResolvedValue(estado(2));

    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={cliente}>
        <OnboardingPage />
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Calendario y períodos', level: 1 }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /continuar a sedes/i }));
    expect(
      await screen.findByRole('heading', { name: 'Sedes y jornadas', level: 1 }),
    ).toBeInTheDocument();

    // Refresco del estado del servidor (invalidateQueries), que sigue en 2.
    // Se cambia algo más para que TanStack Query no conserve la referencia por
    // «structural sharing» y el efecto de sincronización llegue a ejecutarse.
    await act(async () => {
      const refresco = estado(2);
      refresco.colegio.nombre = 'I.E. Demo (refresco)';
      cliente.setQueryData(['onboarding'], refresco);
    });
    await new Promise((listo) => setTimeout(listo, 0));

    expect(screen.getByRole('heading', { name: 'Sedes y jornadas', level: 1 })).toBeInTheDocument();
    expect(guardarColegioOnboarding).toHaveBeenCalledTimes(1);
  });
});

describe('Onboarding · paso 4 (personal)', () => {
  it('muestra el formulario y agrega a la persona con su contraseña temporal', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(5));
    vi.mocked(crearUsuario).mockResolvedValue({
      usuario: {
        ...USUARIO,
        nombres: 'Laura',
        apellidos: 'Ramírez',
        usuario: 'laura@demo',
        numeroDocumento: '1088999',
        debeCambiarPassword: true,
      },
      passwordTemporal: 'Temp-2026!',
    });

    renderPagina();
    await screen.findByRole('heading', { name: 'Personal del colegio' });

    await userEvent.type(screen.getByLabelText('Nombres'), 'Laura');
    await userEvent.type(screen.getByLabelText('Apellidos'), 'Ramírez');
    await userEvent.selectOptions(screen.getByLabelText(/^Tipo de documento/), 'TI');
    await userEvent.type(screen.getByLabelText('Número de documento'), '1088999');
    await userEvent.type(screen.getByLabelText('Nombre de usuario'), 'laura@demo');
    await userEvent.selectOptions(screen.getByLabelText(/^Rol/), 'rol-1');
    await userEvent.selectOptions(screen.getByLabelText(/^Sede/), 'sede-1');

    await userEvent.click(screen.getByRole('button', { name: /agregar al equipo/i }));

    await waitFor(() => expect(crearUsuario).toHaveBeenCalledTimes(1));
    expect(crearUsuario).toHaveBeenCalledWith(
      expect.objectContaining({
        nombres: 'Laura',
        apellidos: 'Ramírez',
        usuario: 'laura@demo',
        tipoDocumento: 'TI',
        numeroDocumento: '1088999',
        rolId: 'rol-1',
        esAdmin: false,
        alcance: 'ESPECIFICAS',
        sedesIds: ['sede-1'],
      }),
    );
    expect(await screen.findByText('Temp-2026!')).toBeInTheDocument();
  });

  it('no agrega si el formulario está incompleto', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(5));

    renderPagina();
    await screen.findByRole('heading', { name: 'Personal del colegio' });
    await userEvent.click(screen.getByRole('button', { name: /agregar al equipo/i }));

    expect(
      await screen.findByText(/Completa nombres, apellidos, documento, usuario y rol/i),
    ).toBeInTheDocument();
    expect(crearUsuario).not.toHaveBeenCalled();
  });

  it('muestra el mensaje por defecto ante un error que no es de la API', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(5));
    vi.mocked(crearUsuario).mockRejectedValue(new Error('boom'));

    renderPagina();
    await screen.findByRole('heading', { name: 'Personal del colegio' });
    await userEvent.type(screen.getByLabelText('Nombres'), 'Laura');
    await userEvent.type(screen.getByLabelText('Apellidos'), 'Ramírez');
    await userEvent.type(screen.getByLabelText('Número de documento'), '1088999');
    await userEvent.type(screen.getByLabelText('Nombre de usuario'), 'laura@demo.edu.co');
    await userEvent.selectOptions(screen.getByLabelText(/^Rol/), 'rol-1');
    await userEvent.click(screen.getByRole('button', { name: /agregar al equipo/i }));

    expect(await screen.findByText('No se pudo agregar a la persona.')).toBeInTheDocument();
  });

  it('da de baja a una persona del listado', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(5));
    vi.mocked(listarEmpleados).mockResolvedValue(personal([EMPLEADO]));
    vi.mocked(actualizarUsuario).mockResolvedValue({ ...USUARIO, activo: false });

    renderPagina();
    await screen.findByText('Carlos Pérez');
    await userEvent.click(screen.getByRole('button', { name: 'Quitar' }));

    await waitFor(() =>
      expect(actualizarUsuario).toHaveBeenCalledWith('persona-1', { activo: false }),
    );
    expect(await screen.findByText(/quedó inactivo/i)).toBeInTheDocument();
  });

  it('informa si la baja falla', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(5));
    vi.mocked(listarEmpleados).mockResolvedValue(personal([EMPLEADO]));
    vi.mocked(actualizarUsuario).mockRejectedValue(new Error('boom'));

    renderPagina();
    await screen.findByText('Carlos Pérez');
    await userEvent.click(screen.getByRole('button', { name: 'Quitar' }));

    expect(await screen.findByText('No se pudo quitar a la persona.')).toBeInTheDocument();
  });
});

describe('Onboarding · paso 5 (CSV de matrículas)', () => {
  it('lee el archivo, marca la fila válida y la importa', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(6));
    vi.mocked(importarMatriculas).mockResolvedValue({ creadas: 1, errores: [] });

    renderPagina();
    await screen.findByRole('heading', { name: 'Estudiantes' });

    const csv = [
      'documento,nombres,apellidos,correo,sede,grado,letra,jornada',
      '1098765432,Ana María,Gómez,ana@demo.edu.co,Sede Principal,6,A,Mañana',
    ].join('\n');
    const archivo = new File([csv], 'matriculas.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText(/elegir archivo csv/i), {
      target: { files: [archivo] },
    });

    expect(await screen.findByText('1098765432')).toBeInTheDocument();
    expect(screen.getByText('Válida')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /importar 1 fila/i }));

    await waitFor(() => expect(importarMatriculas).toHaveBeenCalledTimes(1));
    expect(importarMatriculas).toHaveBeenCalledWith({
      filas: [
        expect.objectContaining({
          documento: '1098765432',
          sede: 'Sede Principal',
          grado: '6',
          letra: 'A',
          jornada: 'Mañana',
        }),
      ],
    });
    expect(await screen.findByText(/Se matricularon 1 estudiante/)).toBeInTheDocument();
  });

  it('marca como inválida la fila cuyo curso no existe y bloquea la importación', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(6));

    renderPagina();
    await screen.findByRole('heading', { name: 'Estudiantes' });

    const csv = [
      'documento,nombres,apellidos,correo,sede,grado,letra,jornada',
      '1098765433,,,,Sede Fantasma,6,A,Mañana',
    ].join('\n');
    const archivo = new File([csv], 'otro.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText(/elegir archivo csv/i), {
      target: { files: [archivo] },
    });

    expect(await screen.findByText(/no existe en el colegio/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /importar 0 fila/i })).toBeDisabled();
  });

  it('continúa al resumen y guarda el paso', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(6));
    vi.mocked(guardarPasoOnboarding).mockResolvedValue(estado(7));

    renderPagina();
    await screen.findByRole('heading', { name: 'Estudiantes' });
    await userEvent.click(screen.getByRole('button', { name: /continuar al resumen/i }));

    await waitFor(() => expect(guardarPasoOnboarding).toHaveBeenCalledWith(7));
    expect(await screen.findByRole('heading', { name: 'Todo listo' })).toBeInTheDocument();
  });

  it('avisa si el archivo no se puede leer', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(6));

    renderPagina();
    await screen.findByRole('heading', { name: 'Estudiantes' });

    const archivo = new File(['x'], 'roto.csv', { type: 'text/csv' });
    Object.defineProperty(archivo, 'text', {
      value: () => Promise.reject(new Error('ilegible')),
      configurable: true,
    });
    fireEvent.change(screen.getByLabelText(/elegir archivo csv/i), {
      target: { files: [archivo] },
    });

    expect(await screen.findByText(/No pudimos leer el archivo/)).toBeInTheDocument();
  });

  it('informa si la importación falla', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(6));
    vi.mocked(importarMatriculas).mockRejectedValue(new Error('boom'));

    renderPagina();
    await screen.findByRole('heading', { name: 'Estudiantes' });

    const csv = [
      'documento,nombres,apellidos,correo,sede,grado,letra,jornada',
      '1098765432,Ana María,Gómez,ana@demo.edu.co,Sede Principal,6,A,Mañana',
    ].join('\n');
    fireEvent.change(screen.getByLabelText(/elegir archivo csv/i), {
      target: { files: [new File([csv], 'matriculas.csv', { type: 'text/csv' })] },
    });

    await screen.findByText('1098765432');
    await userEvent.click(screen.getByRole('button', { name: /importar 1 fila/i }));

    expect(await screen.findByText('No se pudo importar el CSV.')).toBeInTheDocument();
  });
});

describe('Onboarding · bienvenida, cabecera y gestos', () => {
  afterEach(() => {
    // `?bienvenida=1` se prueba cambiando la URL: se devuelve a la normal.
    window.history.pushState({}, '', '/');
  });

  /** Colegio recién creado: sin DANE, sin sedes y en el paso 1. */
  function estadoVacio() {
    const datos = estado(1);
    datos.sedes = [];
    datos.colegio.codigoDane = '';
    datos.colegio.nombre = '';
    return datos;
  }

  it('muestra la bienvenida solo con el colegio vacío', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estadoVacio());
    renderPagina();

    expect(
      await screen.findByRole('heading', { name: /empecemos a configurar tu colegio/i }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /empezar/i }));

    // «Empezar» entra al paso 1, que no cuenta como uno más de la bienvenida.
    expect(await screen.findByLabelText('Código DANE')).toBeInTheDocument();
    expect(screen.getByText(/de 7 · Colegio/)).toBeInTheDocument();
  });

  it('la bienvenida cierra la sesión de verdad', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estadoVacio());
    renderPagina();

    await screen.findByRole('heading', { name: /empecemos a configurar tu colegio/i });
    await userEvent.click(screen.getByRole('button', { name: /cerrar sesión/i }));

    await waitFor(() => expect(cerrarSesion).toHaveBeenCalledTimes(1));
    expect(mockPush).toHaveBeenCalledWith('/login');
  });

  it('no repite la bienvenida si el colegio ya tiene sedes', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    renderPagina();

    await screen.findByLabelText('Código DANE');
    expect(
      screen.queryByRole('heading', { name: /empecemos a configurar tu colegio/i }),
    ).toBeNull();
  });

  it('la cabecera dice el paso y el título, y la barra lo refleja', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(3));
    renderPagina();

    expect(await screen.findByText(/de 7 · Sedes y jornadas/)).toBeInTheDocument();
    const barras = screen.getAllByRole('progressbar');
    expect(barras.length).toBeGreaterThan(0);
    for (const barra of barras) {
      expect(barra).toHaveAttribute('aria-valuenow', '3');
      expect(barra).toHaveAttribute('aria-valuemax', '7');
    }
  });

  it('en el paso 1 la cabecera no muestra el botón de volver', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(1));
    renderPagina();

    await screen.findByLabelText('Código DANE');
    expect(screen.queryByRole('button', { name: /paso anterior/i })).toBeNull();
  });

  it('deslizar a la derecha vuelve al paso anterior', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(3));
    renderPagina();

    await screen.findByRole('heading', { name: 'Sedes y jornadas', level: 1 });
    const main = screen.getByRole('main');
    fireEvent.touchStart(main, { touches: [{ clientX: 100, clientY: 300 }] });
    fireEvent.touchEnd(main, { changedTouches: [{ clientX: 220, clientY: 302 }] });

    expect(
      await screen.findByRole('heading', { name: 'Calendario y períodos', level: 1 }),
    ).toBeInTheDocument();
  });

  it('deslizar a la izquierda avanza y guarda como el botón', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(3));
    vi.mocked(guardarSedeOnboarding).mockResolvedValue(estado(4));
    renderPagina();

    await screen.findByRole('heading', { name: 'Sedes y jornadas', level: 1 });
    const main = screen.getByRole('main');
    fireEvent.touchStart(main, { touches: [{ clientX: 220, clientY: 300 }] });
    fireEvent.touchEnd(main, { changedTouches: [{ clientX: 100, clientY: 300 }] });

    await waitFor(() => expect(guardarSedeOnboarding).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByRole('heading', { name: 'Estructura académica', level: 1 }),
    ).toBeInTheDocument();
  });

  it('no avanza con el gesto si el paso está incompleto', async () => {
    const datos = estado(3);
    datos.sedes[0]!.jornadas = [];
    vi.mocked(getOnboarding).mockResolvedValue(datos);
    renderPagina();

    await screen.findByRole('heading', { name: 'Sedes y jornadas', level: 1 });
    const main = screen.getByRole('main');
    fireEvent.touchStart(main, { touches: [{ clientX: 220, clientY: 300 }] });
    fireEvent.touchEnd(main, { changedTouches: [{ clientX: 100, clientY: 300 }] });

    expect(guardarSedeOnboarding).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Sedes y jornadas', level: 1 })).toBeInTheDocument();
  });

  it('un deslizamiento vertical no cambia de paso', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(3));
    renderPagina();

    await screen.findByRole('heading', { name: 'Sedes y jornadas', level: 1 });
    const main = screen.getByRole('main');
    fireEvent.touchStart(main, { touches: [{ clientX: 220, clientY: 200 }] });
    fireEvent.touchEnd(main, { changedTouches: [{ clientX: 170, clientY: 300 }] });

    expect(screen.getByRole('heading', { name: 'Sedes y jornadas', level: 1 })).toBeInTheDocument();
    expect(guardarSedeOnboarding).not.toHaveBeenCalled();
  });

  it('las flechas del teclado mueven de paso', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(3));
    vi.mocked(guardarSedeOnboarding).mockResolvedValue(estado(4));
    renderPagina();

    await screen.findByRole('heading', { name: 'Sedes y jornadas', level: 1 });
    // El listener vive en un efecto: se reintenta el evento hasta que esté
    // registrado (si no, bajo carga el keyDown se pierde y el test parpadea).
    await waitFor(() => {
      fireEvent.keyDown(window, { key: 'ArrowRight' });
      expect(guardarSedeOnboarding).toHaveBeenCalled();
    });

    expect(
      await screen.findByRole('heading', { name: 'Estructura académica', level: 1 }),
    ).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(
      await screen.findByRole('heading', { name: 'Sedes y jornadas', level: 1 }),
    ).toBeInTheDocument();
  });

  it('las flechas no mueven de paso mientras se escribe en un campo', async () => {
    vi.mocked(getOnboarding).mockResolvedValue(estado(3));
    renderPagina();

    const nombre = await screen.findByLabelText('Nombre de la sede');
    nombre.focus();
    fireEvent.keyDown(nombre, { key: 'ArrowLeft' });

    expect(screen.getByRole('heading', { name: 'Sedes y jornadas', level: 1 })).toBeInTheDocument();
  });
});

describe('Onboarding · paso 7 (resumen)', () => {
  it('«Entrar al dashboard» pregunta antes de cerrar el asistente', async () => {
    const datos = estado(7);
    vi.mocked(getOnboarding).mockResolvedValue(datos);
    // La API devuelve el estado ya cerrado: de ahí sale la redirección.
    vi.mocked(finalizarOnboarding).mockResolvedValue({
      completado: true,
      estado: { ...datos, completado: true },
    });

    renderPagina();

    await userEvent.click(await screen.findByRole('button', { name: /entrar al dashboard/i }));
    // Primero pregunta: cerrar el asistente no se deshace desde la interfaz.
    expect(screen.getByText('¿Seguro que deseas terminar?')).toBeInTheDocument();
    expect(screen.getByText('Se cerrará el asistente y pasarás al panel.')).toBeInTheDocument();
    expect(finalizarOnboarding).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /seguir aquí/i }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(finalizarOnboarding).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /entrar al dashboard/i }));
    await userEvent.click(await screen.findByRole('button', { name: /sí, terminar/i }));
    await waitFor(() => expect(finalizarOnboarding).toHaveBeenCalledTimes(1));
    // La navegación la hace el efecto de «completado», con `replace`.
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/dashboard'));
  });
});
