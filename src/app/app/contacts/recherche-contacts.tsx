"use client";

import { useState } from "react";
import Link from "next/link";
import { Search, Phone, Building2, SearchX, Users } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EtatVide } from "@/components/etat-vide";
import { useT } from "@/lib/i18n/contexte";
import { CLASSES_COULEUR, type CouleurEtiquette } from "@/lib/contacts/etiquettes";

type Contact = { id: string; nom: string; telephone: string; email: string | null; compteNom: string | null; etiquettes: string[] };
type Etiquette = { id: string; nom: string; couleur: string };

export function RechercheContacts({ contacts, etiquettes }: { contacts: Contact[]; etiquettes: Etiquette[] }) {
  const t = useT();
  const [recherche, setRecherche] = useState("");
  const [etiquetteId, setEtiquetteId] = useState<string | null>(null);
  const terme = recherche.trim().toLowerCase();
  const parRecherche = terme
    ? contacts.filter((c) => [c.nom, c.compteNom, c.telephone, c.email].some((champ) => champ?.toLowerCase().includes(terme)))
    : contacts;
  const filtres = etiquetteId ? parRecherche.filter((c) => c.etiquettes.includes(etiquetteId)) : parRecherche;
  const nomsEtiquettes = new Map(etiquettes.map((e) => [e.id, e]));

  return (
    <div className="flex flex-col gap-4">
      <div className="relative w-full max-w-xs">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder={t("Rechercher un contact…")} className="pl-8" aria-label={t("Rechercher un contact")} />
      </div>

      {etiquettes.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("Filtrer par étiquette")}>
          <button type="button" aria-pressed={etiquetteId === null} onClick={() => setEtiquetteId(null)} className={`rounded-full border px-2.5 py-0.5 text-xs ${etiquetteId === null ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
            {t("Tous")}
          </button>
          {etiquettes.map((e) => (
            <button key={e.id} type="button" aria-pressed={etiquetteId === e.id} onClick={() => setEtiquetteId(etiquetteId === e.id ? null : e.id)} className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${CLASSES_COULEUR[e.couleur as CouleurEtiquette] ?? CLASSES_COULEUR.GRIS} ${etiquetteId === e.id ? "ring-2 ring-foreground" : ""}`}>
              {e.nom}
            </button>
          ))}
        </div>
      ) : null}

      <Card className="p-0">
        <div className="flex flex-col divide-y divide-border">
          {filtres.map((c, index) => (
            <Link
              key={c.id}
              href={`/app/contacts/${c.id}`}
              style={{ animationDelay: `${Math.min(index, 8) * 30}ms` }}
              className="group/ligne relative flex animate-in fade-in flex-col gap-0.5 overflow-hidden px-4 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3 fill-mode-both duration-300 hover:bg-muted/50"
            >
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 w-0.5 scale-y-0 bg-primary transition-transform duration-150 group-hover/ligne:scale-y-100"
              />
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="min-w-0 font-medium transition-transform duration-150 group-hover/ligne:translate-x-1 sm:truncate">{c.nom}</span>
                {c.etiquettes.map((id) => {
                  const e = nomsEtiquettes.get(id);
                  return e ? (
                    <span key={id} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${CLASSES_COULEUR[e.couleur as CouleurEtiquette] ?? CLASSES_COULEUR.GRIS}`}>
                      {e.nom}
                    </span>
                  ) : null;
                })}
              </span>
              <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground sm:shrink-0">
                {c.compteNom ? (
                  <span className="flex items-center gap-1">
                    <Building2 className="size-3" aria-hidden />
                    {c.compteNom}
                  </span>
                ) : null}
                <span className="flex items-center gap-1 whitespace-nowrap">
                  <Phone className="size-3" aria-hidden />
                  {c.telephone}
                </span>
              </span>
            </Link>
          ))}
          {filtres.length === 0 ? (
            <EtatVide
              icone={terme ? SearchX : Users}
              titre={terme ? t("Aucun contact ne correspond à cette recherche.") : t("Aucun contact pour le moment.")}
              description={terme ? t("Essayez un autre nom, ou effacez la recherche.") : t("Ajoutez votre premier contact pour commencer à suivre vos clients.")}
            />
          ) : null}
        </div>
      </Card>
    </div>
  );
}
