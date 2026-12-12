/** DocumentosService — emisión de certificados y verificación pública. */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  ErrorCodes,
  type AnularCertificadoRequest,
  type CertificadoDetalle,
  type CertificadoEmitido,
  type CertificadoVerificacion,
  type CrearPlantillaRequest,
  type EmitirCertificadoRequest,
  type ListarCertificadosQuery,
  type PlantillaDocumento,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import { AuditService } from '../../shared/audit.service';
import { DocumentosRepository } from './documentos.repository';
import { aCertificadoVerificacion } from './documentos.mapper';

export interface ActorDocumentos {
  colegioId: string;
  usuarioId: string;
}

function contexto(actor: ActorDocumentos): TenantContext {
  return { colegioId: actor.colegioId, isPlatformAdmin: false, userId: actor.usuarioId };
}

@Injectable()
export class DocumentosService {
  constructor(
    private readonly repo: DocumentosRepository,
    private readonly audit: AuditService,
  ) {}

  plantillas(actor: ActorDocumentos): Promise<PlantillaDocumento[]> {
    return this.repo.plantillas(contexto(actor));
  }

  async crearPlantilla(
    actor: ActorDocumentos,
    datos: CrearPlantillaRequest,
  ): Promise<{ id: string }> {
    const fila = await this.repo.crearPlantilla(contexto(actor), datos);
    await this.audit.registrar({
      accion: 'CREATE',
      entidad: 'plantillas_certificados',
      entidadId: fila.id,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo: 'plantilla creada' },
    });
    return fila;
  }

  async emitir(
    actor: ActorDocumentos,
    datos: EmitirCertificadoRequest,
  ): Promise<{ id: string; codigoVerificacion: string; consecutivo: string }> {
    const plantilla = await this.repo.plantilla(contexto(actor), datos.plantillaId);
    if (plantilla === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Plantilla no encontrada');
    if (!plantilla.activa)
      throw apiError(ErrorCodes.INVALID_INPUT, 409, 'La plantilla está inactiva');
    if (!(await this.repo.estudianteExiste(contexto(actor), datos.estudianteId))) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Estudiante no encontrado');
    }
    if (
      datos.anioLectivoId !== undefined &&
      !(await this.repo.anioExiste(contexto(actor), datos.anioLectivoId))
    ) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Año lectivo no encontrado');
    }
    const fila = await this.repo.emitir(contexto(actor), datos, actor.usuarioId);
    await this.audit.registrar({
      accion: 'CREATE',
      entidad: 'certificados',
      entidadId: fila.id,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo: 'certificado emitido' },
    });
    return fila;
  }

  listar(actor: ActorDocumentos, filtros: ListarCertificadosQuery): Promise<CertificadoEmitido[]> {
    return this.repo.listar(contexto(actor), filtros);
  }

  async detalle(actor: ActorDocumentos, id: string): Promise<CertificadoDetalle> {
    const fila = await this.repo.detalle(contexto(actor), id);
    if (fila === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Certificado no encontrado');
    return fila;
  }

  /**
   * Anula un certificado vigente. Es irreversible: si se equivocó, se emite uno
   * nuevo. El motivo queda en la auditoría; no se expone en la verificación.
   */
  async anular(
    actor: ActorDocumentos,
    id: string,
    datos: AnularCertificadoRequest,
  ): Promise<{ id: string; estado: 'ANULADO' }> {
    const actual = await this.repo.detalle(contexto(actor), id);
    if (actual === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Certificado no encontrado');
    if (actual.estado === 'ANULADO') {
      throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'El certificado ya está anulado');
    }

    const fila = await this.repo.anular(contexto(actor), id, datos.motivo, actor.usuarioId);
    if (fila === null) {
      throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'El certificado ya está anulado');
    }

    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'certificados',
      entidadId: id,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: {
        motivo: 'certificado anulado',
        cambios: {
          estado: { antes: 'VIGENTE', despues: 'ANULADO' },
          motivoAnulacion: { antes: null, despues: datos.motivo },
        },
      },
    });

    return { id: fila.id, estado: 'ANULADO' };
  }

  async verificar(codigo: string): Promise<CertificadoVerificacion | null> {
    const fila = await this.repo.verificar(codigo);
    return fila === null ? null : aCertificadoVerificacion(fila);
  }
}
