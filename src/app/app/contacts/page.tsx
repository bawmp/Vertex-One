import { redirect } from "next/navigation";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { UserPlus } from "lucide-react";
import { avecEntreprise } from "@/db/client";
import { contact, compteClient, contactEtiquette, etiquette } from "@/db/schema";
import { recupererUtilisateurConnecte } from "@/lib/session";
import { peut } from "@/lib/permissions";
import { idsVisibles } from "@/lib/portee";
import { Button } from "@/components/ui/button";
import { RechercheContacts } from "./recherche-contacts";
import { getT } from "@/lib/i18n/langue";

export default async function PageContacts() {
  const t = await getT();
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");

  const { contacts, etiquettes } = await avecEntreprise(utilisateurConnecte.entrepriseId, async (tx) => {
    const visibles = await idsVisibles(tx, utilisateurConnecte, "CRM");
    const lignes = await tx
      .select({ id: contact.id, nom: contact.nom, telephone: contact.telephone, email: contact.email, compteNom: compteClient.nom, assigneAId: contact.assigneAId })
      .from(contact)
      .leftJoin(compteClient, eq(contact.compteId, compteClient.id));
    const visiblesLignes = visibles === "TOUT" ? lignes : lignes.filter((c) => visibles.includes(c.assigneAId));
    const liens = await tx.select({ contactId: contactEtiquette.contactId, etiquetteId: contactEtiquette.etiquetteId }).from(contactEtiquette);
    const parContact = new Map<string, string[]>();
    for (const l of liens) parContact.set(l.contactId, [...(parContact.get(l.contactId) ?? []), l.etiquetteId]);
    const etiquettes = await tx.select({ id: etiquette.id, nom: etiquette.nom, couleur: etiquette.couleur }).from(etiquette).orderBy(etiquette.nom);
    return { contacts: visiblesLignes.map((c) => ({ id: c.id, nom: c.nom, telephone: c.telephone, email: c.email, compteNom: c.compteNom, etiquettes: parContact.get(c.id) ?? [] })), etiquettes };
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("Contacts")}</h1>
          <p className="text-muted-foreground">
            {contacts.length > 1 ? t("{n} contacts visibles.", { n: contacts.length }) : t("{n} contact visible.", { n: contacts.length })}
          </p>
        </div>
        {peut(utilisateurConnecte, "CRM", "CREER") ? (
          <Button render={<Link href="/app/contacts/nouveau" />} nativeButton={false}>
            <UserPlus data-icon="inline-start" aria-hidden />
            {t("Nouveau contact")}
          </Button>
        ) : null}
      </div>

      <RechercheContacts contacts={contacts} etiquettes={etiquettes} />
    </div>
  );
}
