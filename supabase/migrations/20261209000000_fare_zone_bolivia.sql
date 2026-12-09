-- Zona de tarifa en toda Bolivia: expreso si toca el aeropuerto; urbana si ambos puntos están en el área urbana de Santa Cruz;
-- intermunicipal si alguno cae en la periferia de Santa Cruz (envolvente del área metropolitana); en otro departamento, urbana.
-- La envolvente es APROXIMADA (región metropolitana: Montero, Warnes, Cotoca, La Guardia, El Torno, Porongo): confirmar límites con el sindicato.
create or replace function private.fare_zone_for(p_origin extensions.geography, p_dest extensions.geography)
returns public.fare_zone language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.fare_zones z where z.kind = 'airport'
                 and (extensions.st_intersects(z.area, p_origin) or extensions.st_intersects(z.area, p_dest))) then 'express'::public.fare_zone
    when exists (select 1 from public.fare_zones z where z.kind = 'urban_area' and extensions.st_intersects(z.area, p_origin))
     and exists (select 1 from public.fare_zones z where z.kind = 'urban_area' and extensions.st_intersects(z.area, p_dest)) then 'urban'::public.fare_zone
    when extensions.st_intersects(extensions.st_makeenvelope(-63.70, -18.25, -62.80, -17.20, 4326), p_origin::extensions.geometry)
      or extensions.st_intersects(extensions.st_makeenvelope(-63.70, -18.25, -62.80, -17.20, 4326), p_dest::extensions.geometry) then 'intermunicipal'::public.fare_zone
    else 'urban'::public.fare_zone
  end
$$;
comment on table public.fare_zones is 'Geocercas de tarifa: urban_area y airport (dentro = expreso). Fuera de urban_area pero dentro de la envolvente metropolitana de Santa Cruz (aprox., ver fare_zone_for) = intermunicipal; otros departamentos = urbana. Sin escritura por API: las edita un admin por SQL.';
