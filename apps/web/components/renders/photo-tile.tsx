import Image from "next/image";
import Link from "next/link";

import type { SavedPhoto } from "../../lib/photos/types";
import { when } from "../../lib/plans/when";
import { Chip } from "../menu/chip";
import { photoUrl } from "../scene/photos";

interface Props {
  planId: string;
  planName: string;
  photo: SavedPhoto;
  /** La versión en que va el plano. */
  version: number;
  now: Date;
}

export function PhotoTile({ planId, planName, photo, version, now }: Props) {
  return (
    <Link
      href={`/renders/${planId}/${photo.id}`}
      className="bg-sheet shadow-card hover:shadow-lift flex h-full flex-col overflow-hidden rounded-xl transition-shadow"
    >
      <Image
        src={photoUrl(planId, photo.id)}
        alt={`Render de ${planName}, versión ${photo.version}`}
        unoptimized
        width={photo.width}
        height={photo.height}
        loading="lazy"
        className="bg-paper-deep aspect-[16/10] w-full object-cover"
      />
      <div className="flex flex-1 flex-col gap-0.5 px-3 pt-2.5 pb-3">
        <p className="line-clamp-2 leading-snug font-medium">{planName}</p>
        <p className="text-ink-soft text-[0.8125rem]">
          Versión {photo.version} · {when(photo.at, now)}
        </p>
        {photo.render ? (
          <p className="pt-1">
            <Chip>Realista</Chip>
          </p>
        ) : null}
        {photo.version < version ? (
          <p className="mt-auto pt-2">
            <Chip tone="doubt">El plano cambió después</Chip>
          </p>
        ) : null}
      </div>
    </Link>
  );
}
