-- Aditiva: el bucket `sources` acepta también los originales DWFx y SVG de un plano importado.
-- Sin ella el plano se crea igual, pero no queda guardada la copia del archivo (lib/imports/create.ts).
update storage.buckets
set allowed_mime_types = (
  select array_agg(distinct kind order by kind)
  from unnest(allowed_mime_types || array['model/vnd.dwfx+xps', 'image/svg+xml']) as kind
)
where id = 'sources' and allowed_mime_types is not null;
