"use client";

import { useState, useTransition } from "react";
import { Plus, Tag, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { poserEtiquette, retirerEtiquette } from "@/lib/actions/etiquette";
import { CLASSES_COULEUR, COULEURS_ETIQUETTE, LIBELLES_COULEUR, type CouleurEtiquette } from "@/lib/contacts/etiquettes";
import { useT } from "@/lib/i18n/contexte";

export type EtiquetteLigne = { id: string; nom: string; couleur: string };

/** Étiquettes libres d'un contact (2026-12-14) : pastilles retirables, ajout d'une étiquette existante en un clic ou création d'une nouvelle. */
export function EtiquettesContact({ contactId, posees, toutes, peutModifier }: { contactId: string; posees: EtiquetteLigne[]; toutes: EtiquetteLigne[]; peutModifier: boolean }) {
  const t = useT();
  const [enCours, demarrer] = useTransition();
  const [ouvert, setOuvert] = useState(false);
  const [nom, setNom] = useState("");
  const [couleur, setCouleur] = useState<CouleurEtiquette>("BLEU");
  const [erreur, setErreur] = useState<string | null>(null);
  const idsPoses = new Set(posees.map((e) => e.id));
  const disponibles = toutes.filter((e) => !idsPoses.has(e.id));

  function agir(f: () => Promise<{ erreur?: string }>) {
    setErreur(null);
    demarrer(async () => {
      const r = await f();
      setErreur(r.erreur ?? null);
      if (!r.erreur) setNom("");
    });
  }

  if (posees.length === 0 && !peutModifier) return null;
  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Tag className="size-4 text-muted-foreground" aria-hidden />
        <span className="font-medium">{t("Étiquettes")}</span>
        {posees.length === 0 ? <span className="text-xs text-muted-foreground">{t("Aucune étiquette.")}</span> : null}
        {posees.map((e) => (
          <span key={e.id} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${CLASSES_COULEUR[e.couleur as CouleurEtiquette] ?? CLASSES_COULEUR.GRIS}`}>
            {e.nom}
            {peutModifier ? (
              <button type="button" aria-label={t("Retirer l'étiquette {nom}", { nom: e.nom })} disabled={enCours} onClick={() => agir(() => retirerEtiquette(contactId, e.id))} className="rounded-full hover:bg-black/10">
                <X className="size-3" aria-hidden />
              </button>
            ) : null}
          </span>
        ))}
        {peutModifier ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setOuvert((v) => !v)}>
            <Plus data-icon="inline-start" aria-hidden />
            {t("Ajouter")}
          </Button>
        ) : null}
      </div>

      {ouvert && peutModifier ? (
        <div className="flex flex-col gap-2 border-t pt-2">
          {disponibles.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">{t("Existantes :")}</span>
              {disponibles.map((e) => (
                <button key={e.id} type="button" disabled={enCours} onClick={() => agir(() => poserEtiquette(contactId, { etiquetteId: e.id }))} className={`rounded-full px-2.5 py-0.5 text-xs font-medium hover:opacity-80 ${CLASSES_COULEUR[e.couleur as CouleurEtiquette] ?? CLASSES_COULEUR.GRIS}`}>
                  + {e.nom}
                </button>
              ))}
            </div>
          ) : null}
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(ev) => {
              ev.preventDefault();
              agir(() => poserEtiquette(contactId, { nom, couleur }));
            }}
          >
            <Input value={nom} onChange={(e) => setNom(e.target.value)} placeholder={t("Nouvelle étiquette (ex. VIP)")} aria-label={t("Nom de la nouvelle étiquette")} maxLength={30} className="max-w-52" />
            <div className="flex items-center gap-1" role="radiogroup" aria-label={t("Couleur")}>
              {COULEURS_ETIQUETTE.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={couleur === c} aria-label={t(LIBELLES_COULEUR[c])} onClick={() => setCouleur(c)} className={`size-5 rounded-full border-2 ${CLASSES_COULEUR[c]} ${couleur === c ? "border-foreground" : "border-transparent"}`} />
              ))}
            </div>
            <Button type="submit" size="sm" disabled={enCours || nom.trim() === ""}>
              {t("Créer et poser")}
            </Button>
          </form>
        </div>
      ) : null}
      {erreur ? <p role="alert" className="text-xs text-destructive">{erreur}</p> : null}
    </div>
  );
}
