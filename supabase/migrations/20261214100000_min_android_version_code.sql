-- Versión mínima de la app: retira APK rotos. Mínimo 0 = no se bloquea ninguna versión.
-- La auditoría existente (trigger app_config_audit) guarda la fila completa (to_jsonb), así que ya registra la columna.
alter table public.app_config add column min_android_version_code integer not null default 0 check (min_android_version_code >= 0);
comment on column public.app_config.min_android_version_code is 'versionCode mínimo de Android: la app con uno menor muestra "Actualiza Vyro". 0 = sin mínimo.';
grant select (min_android_version_code) on public.app_config to authenticated;
grant update (min_android_version_code) on public.app_config to authenticated;
