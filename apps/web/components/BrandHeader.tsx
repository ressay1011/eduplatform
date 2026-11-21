/**
 * Encabezado de marca: marca (icono de la plataforma o iniciales del colegio) +
 * nombre + DANE.
 */
import Image from 'next/image';

interface BrandHeaderProps {
  nombre: string;
  /** DANE del colegio; null en el login unificado (el colegio aún no se conoce). */
  codigoDane: string | null;
  /** Iniciales del colegio: el respaldo cuando no hay marca que pintar. */
  iniciales: string;
  /**
   * Marca que sustituye a las iniciales. En el login es el icono de EduPlatform
   * mientras no hay colegio resuelto.
   */
  marcaUrl?: string | null;
}

export function BrandHeader({ nombre, codigoDane, iniciales, marcaUrl = null }: BrandHeaderProps) {
  const conMarca = marcaUrl !== null && marcaUrl !== '';
  return (
    <header className="brand-header">
      <div className={`brand-logo${conMarca ? ' brand-logo--marca' : ''}`} aria-hidden="true">
        {conMarca ? (
          // SVG propio y pequeño: `unoptimized` evita el optimizador de Next, que
          // no aporta nada con un vector y añadiría un viaje extra.
          <Image src={marcaUrl} alt="" width={64} height={64} unoptimized priority />
        ) : (
          iniciales
        )}
      </div>
      <div>
        <h1 className="brand-name">{nombre}</h1>
        {codigoDane !== null && codigoDane !== '' ? (
          <p className="m3-body-small brand-dane">DANE {codigoDane}</p>
        ) : (
          <p className="m3-body-small brand-dane">Plataforma escolar</p>
        )}
      </div>
    </header>
  );
}
