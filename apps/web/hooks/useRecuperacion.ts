'use client';

/** Hooks de la cola de recuperación (solo admin del colegio). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PasswordRestablecida, SolicitudRecuperacionListado } from '@eduplatform/types';
import {
  descartarSolicitudRecuperacion,
  listarSolicitudesRecuperacion,
  restablecerSolicitudRecuperacion,
} from '@/lib/api';

export const RECUPERACION_KEY = ['recuperacion', 'solicitudes'] as const;

export function useSolicitudesRecuperacion(habilitado = true) {
  return useQuery<SolicitudRecuperacionListado[]>({
    queryKey: RECUPERACION_KEY,
    queryFn: listarSolicitudesRecuperacion,
    enabled: habilitado,
    staleTime: 10_000,
    refetchInterval: 10_000,
  });
}

function invalidar(qc: ReturnType<typeof useQueryClient>): Promise<void> {
  return Promise.all([
    qc.invalidateQueries({ queryKey: RECUPERACION_KEY }),
    qc.invalidateQueries({ queryKey: ['panel'] }),
    qc.invalidateQueries({ queryKey: ['usuarios'] }),
  ]).then(() => undefined);
}

export function useRestablecerSolicitud() {
  const qc = useQueryClient();
  return useMutation<PasswordRestablecida, Error, string>({
    mutationFn: restablecerSolicitudRecuperacion,
    onSuccess: () => invalidar(qc),
  });
}

export function useDescartarSolicitud() {
  const qc = useQueryClient();
  return useMutation<{ id: string }, Error, string>({
    mutationFn: descartarSolicitudRecuperacion,
    onSuccess: () => invalidar(qc),
  });
}
