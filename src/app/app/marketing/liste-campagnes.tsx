"use client";

import { useTransition, useState } from "react";
import { Send, Mail, MessageCircle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { envoyerCampagne } from "@/lib/actions/campagne";

type Campagne = {
  id: string;
  nom: string;
  canal: string;
  statut: string;
  envoyeeLe: Date | null;
  nbCibles: number | null;
  nbEnvoyes: number | null;
  nbIgnoresDesinscrits: number | null;
  nbSansAdresse: number | null;
  desinscrits: number;
  ouverts: number;
  cliques: number;
  rebonds: number;
  plaintes: number;
  nbSansAccord: number | null;
};

function taux(partie: number, total: number): string {
  return (total > 0 ? Math.round((partie / total) * 1000) / 10 : 0).toString().replace(".", ",");
}

export function ListeCampagnes({ campagnes, peutEnvoyer }: { campagnes: Campagne[]; peutEnvoyer: boolean }) {
  const [enCours, demarrer] = useTransition();
  const [messages, setMessages] = useState<Record<string, string>>({});

  if (campagnes.length === 0) {
    return <p className="text-sm text-muted-foreground">Aucune campagne pour le moment.</p>;
  }

  return (
    <Card className="p-0">
      <div className="flex flex-col divide-y divide-border">
        {campagnes.map((c, index) => (
          <div
            key={c.id}
            style={{ animationDelay: `${Math.min(index, 8) * 30}ms` }}
            className="group/ligne relative flex animate-in fade-in slide-in-from-bottom-1 flex-col gap-1.5 overflow-hidden px-4 py-2.5 text-sm fill-mode-both duration-300 hover:bg-muted/50"
          >
            <span
              aria-hidden
              className="absolute inset-y-0 left-0 w-0.5 scale-y-0 bg-primary transition-transform duration-150 group-hover/ligne:scale-y-100"
            />
            <div className="flex items-center justify-between gap-3">
              <p className="flex items-center gap-1.5 font-medium transition-transform duration-150 group-hover/ligne:translate-x-1">
                {c.canal === "EMAIL" ? <Mail className="size-3.5 text-muted-foreground" aria-hidden /> : <MessageCircle className="size-3.5 text-muted-foreground" aria-hidden />}
                {c.nom}
              </p>
              <div className="flex items-center gap-2">
                <Badge variant={c.statut === "ENVOYEE" ? "success" : "neutral"}>{c.statut === "ENVOYEE" ? "Envoyée" : "Brouillon"}</Badge>
                {c.statut === "BROUILLON" && peutEnvoyer ? (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={enCours}
                    onClick={() =>
                      demarrer(async () => {
                        const resultat = await envoyerCampagne(c.id);
                        setMessages((m) => ({ ...m, [c.id]: resultat?.erreur ?? resultat?.succes ?? "" }));
                      })
                    }
                  >
                    {enCours ? <Spinner /> : <Send data-icon="inline-start" aria-hidden />}
                    Envoyer
                  </Button>
                ) : null}
              </div>
            </div>
            {c.statut === "ENVOYEE" && c.nbCibles !== null && c.nbEnvoyes !== null ? (
              <p className="text-xs text-muted-foreground">
                {c.nbEnvoyes} message(s) envoyé(s) sur {c.nbCibles} contact(s) ciblé(s)
                {c.nbIgnoresDesinscrits ? ` · ${c.nbIgnoresDesinscrits} ignoré(s) car désinscrit(s)` : ""}
                {c.nbSansAdresse ? ` · ${c.nbSansAdresse} sans adresse e-mail` : ""}
                {c.nbSansAccord ? ` · ${c.nbSansAccord} ignoré(s) faute d'accord` : ""}
                {c.canal === "EMAIL" && c.nbEnvoyes > 0 ? ` · ${c.desinscrits} désinscription(s) (${((c.desinscrits / c.nbEnvoyes) * 100).toFixed(1).replace(".", ",")} %)` : ""}
              </p>
            ) : null}
            {c.statut === "ENVOYEE" && c.canal === "EMAIL" && c.nbEnvoyes ? (
              c.ouverts + c.cliques + c.rebonds + c.plaintes > 0 ? (
                <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  <span>{c.ouverts} ouvert(s) ({taux(c.ouverts, c.nbEnvoyes)} %)</span>
                  <span>{c.cliques} clic(s) ({taux(c.cliques, c.nbEnvoyes)} %)</span>
                  {c.rebonds > 0 ? <span className="text-amber-700 dark:text-amber-400">{c.rebonds} non livré(s)</span> : null}
                  {c.plaintes > 0 ? <span className="text-destructive">{c.plaintes} signalé(s) indésirable(s)</span> : null}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">Ouvertures et clics : pas encore de données (le suivi se remplit quelques minutes après l&apos;envoi, si le suivi est activé chez Resend).</p>
              )
            ) : null}
            {messages[c.id] ? <p className="text-xs text-muted-foreground">{messages[c.id]}</p> : null}
          </div>
        ))}
      </div>
    </Card>
  );
}
