import { NextResponse, type NextRequest } from "next/server";
import { signatureResendValide } from "@/lib/email/suivi-resend";
import { enregistrerEvenementResend } from "@/lib/email/suivi-enregistrement";

/**
 * Webhook de Resend (2026-12-14) : ouvertures, clics, rebonds et plaintes des e-mails envoyés. Rien du contenu n'est cru avant la vérification de la signature
 * (secret `RESEND_WEBHOOK_SECRET`, jamais journalisé) ; sans secret configuré la route refuse tout. Répond 200 aux événements sans suite (inconnu, déjà reçu)
 * pour que Resend ne les rejoue pas.
 */
export async function POST(requete: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET ?? "";
  const corps = await requete.text();
  const valide = signatureResendValide({
    secret,
    id: requete.headers.get("svix-id"),
    horodatage: requete.headers.get("svix-timestamp"),
    signatures: requete.headers.get("svix-signature"),
    corps,
  });
  if (!valide) return NextResponse.json({ erreur: "Signature invalide." }, { status: 401 });

  let evenement: { type?: unknown; data?: { email_id?: unknown; click?: { link?: unknown } } };
  try {
    evenement = JSON.parse(corps);
  } catch {
    return NextResponse.json({ erreur: "Corps invalide." }, { status: 400 });
  }

  const resultat = await enregistrerEvenementResend({
    evenementId: requete.headers.get("svix-id") as string,
    type: evenement.type,
    resendId: evenement.data?.email_id,
    lien: evenement.data?.click?.link,
  });
  return NextResponse.json({ ok: true, resultat });
}
