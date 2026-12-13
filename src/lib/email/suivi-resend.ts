import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Suivi des e-mails par Resend (2026-12-14) — règles pures : vérification de la signature d'un webhook (Resend signe avec Svix) et traduction des types
 * d'événement. Le contenu d'un webhook n'est JAMAIS cru avant que sa signature soit vérifiée.
 */
export const TOLERANCE_SIGNATURE_SECONDES = 5 * 60;

export type TypeEvenementEmail = "OUVERT" | "CLIC" | "REBOND" | "PLAINTE";

const TYPES: Record<string, TypeEvenementEmail> = {
  "email.opened": "OUVERT",
  "email.clicked": "CLIC",
  "email.bounced": "REBOND",
  "email.complained": "PLAINTE",
};

export function typeEvenementEmail(typeResend: unknown): TypeEvenementEmail | null {
  return typeof typeResend === "string" ? (TYPES[typeResend] ?? null) : null;
}

/**
 * Vérifie la signature Svix : HMAC-SHA256 de `${id}.${timestamp}.${corps}` avec le secret (`whsec_…`, base64), comparé en temps constant à chacune des
 * signatures `v1,<base64>` de l'en-tête. Un horodatage trop ancien ou trop lointain est refusé (rejeu).
 */
export function signatureResendValide(params: { secret: string; id: string | null; horodatage: string | null; signatures: string | null; corps: string; maintenant?: Date }): boolean {
  const { secret, id, horodatage, signatures, corps } = params;
  if (!secret || !id || !horodatage || !signatures) return false;
  const secondes = Number(horodatage);
  if (!Number.isFinite(secondes)) return false;
  const maintenant = Math.floor((params.maintenant ?? new Date()).getTime() / 1000);
  if (Math.abs(maintenant - secondes) > TOLERANCE_SIGNATURE_SECONDES) return false;

  const cle = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
  const attendue = createHmac("sha256", cle).update(`${id}.${horodatage}.${corps}`).digest();
  for (const morceau of signatures.split(" ")) {
    const [version, valeur] = morceau.split(",");
    if (version !== "v1" || !valeur) continue;
    const recue = Buffer.from(valeur, "base64");
    if (recue.length === attendue.length && timingSafeEqual(recue, attendue)) return true;
  }
  return false;
}

/** Adresse d'un lien cliqué, bornée (jamais un texte énorme en base). */
export function lienCliqueNettoye(lien: unknown): string | null {
  return typeof lien === "string" && lien.length > 0 ? lien.slice(0, 500) : null;
}

export type StatsEmail = { envoyes: number; ouverts: number; cliques: number; rebonds: number; plaintes: number };

/** Pourcentage (0–100, une décimale) ; 0 quand il n'y a rien d'envoyé. */
export function tauxPourcent(partie: number, total: number): number {
  return total > 0 ? Math.round((partie / total) * 1000) / 10 : 0;
}
