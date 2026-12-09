import { Document, Page, View, Text, Image, StyleSheet } from "@react-pdf/renderer";
import type { EtatStock } from "@/lib/produits/etats-stock";

// Couleurs en hexadécimal direct (react-pdf ne lit pas les variables CSS) : charte Vertex One.
const MARINE = "#233c7e";
const STONE_500 = "#78716c";
const STONE_200 = "#e7e5e4";

const styles = StyleSheet.create({
  page: { paddingTop: 36, paddingHorizontal: 36, paddingBottom: 52, fontSize: 9, fontFamily: "Helvetica", color: "#1c1917" },
  entete: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: 10, marginBottom: 12, borderBottom: `1.5px solid ${MARINE}` },
  gauche: { flexDirection: "row", alignItems: "center", gap: 10 },
  logo: { height: 42, maxWidth: 110, objectFit: "contain" },
  nom: { fontSize: 15, fontWeight: 700 },
  titre: { fontSize: 10.5, color: MARINE, marginTop: 2, fontWeight: 700 },
  sousTitre: { fontSize: 8.5, color: STONE_500, marginTop: 1 },
  droite: { textAlign: "right", fontSize: 8, color: STONE_500, lineHeight: 1.5 },
  resume: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6, paddingHorizontal: 6, marginBottom: 8, backgroundColor: "#f5f5f4" },
  resumeValeur: { fontSize: 11, fontWeight: 700 },
  titresColonnes: { flexDirection: "row", backgroundColor: MARINE, color: "#ffffff", paddingVertical: 5, paddingHorizontal: 4, fontWeight: 700, fontSize: 8 },
  ligne: { flexDirection: "row", paddingVertical: 4, paddingHorizontal: 4, borderBottom: `1px solid ${STONE_200}` },
  vide: { marginTop: 24, textAlign: "center", color: STONE_500 },
  pied: { position: "absolute", bottom: 22, left: 36, right: 36, flexDirection: "row", justifyContent: "space-between", fontSize: 7, color: STONE_500 },
});

export type EtatStockPDFProps = {
  entreprise: { nom: string; niu: string | null };
  logoUrl: string | null;
  etat: EtatStock;
  edite: string;
  nombre: string;
  genereLe: Date;
};

/** Un état du stock (valeur, à réapprovisionner, péremptions) en PDF : le tableau vient de `construireEtat`, le même que celui du fichier Excel. */
export function EtatStockPDF({ entreprise, logoUrl, etat, edite, nombre, genereLe }: EtatStockPDFProps) {
  const total = etat.colonnes.reduce((s, c) => s + c.poids, 0);
  const largeur = (i: number) => ({ width: `${(etat.colonnes[i]!.poids / total) * 100}%`, paddingHorizontal: 5 });
  const align = (i: number) => ({ textAlign: etat.colonnes[i]!.droite ? ("right" as const) : ("left" as const) });
  return (
    <Document title={`${etat.titre} — ${entreprise.nom}`} author="Vertex One">
      <Page size="A4" orientation={etat.colonnes.length > 5 ? "landscape" : "portrait"} style={styles.page}>
        <View style={styles.entete}>
          <View style={styles.gauche}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- composant Image de react-pdf, sans attribut alt */}
            {logoUrl ? <Image src={logoUrl} style={styles.logo} /> : null}
            <View>
              <Text style={styles.nom}>{entreprise.nom}</Text>
              <Text style={styles.titre}>{etat.titre}</Text>
              {etat.sousTitre ? <Text style={styles.sousTitre}>{etat.sousTitre}</Text> : null}
            </View>
          </View>
          <View style={styles.droite}>
            <Text>{edite}</Text>
            <Text>{nombre}</Text>
            {entreprise.niu ? <Text>NIU {entreprise.niu}</Text> : null}
          </View>
        </View>

        {etat.resume.map((r, i) => (
          <View key={i} style={styles.resume}>
            <Text>{r.libelle}</Text>
            <Text style={styles.resumeValeur}>{r.valeur}</Text>
          </View>
        ))}

        <View style={styles.titresColonnes} fixed>
          {etat.colonnes.map((c, i) => (
            <Text key={i} style={{ ...largeur(i), ...align(i) }}>{c.titre}</Text>
          ))}
        </View>
        {etat.lignes.map((l, k) => (
          <View key={k} style={styles.ligne} wrap={false}>
            {l.map((c, i) => (
              <Text key={i} style={{ ...largeur(i), ...align(i), fontWeight: i === 0 ? 700 : 400 }}>{c.texte}</Text>
            ))}
          </View>
        ))}
        {etat.lignes.length === 0 ? <Text style={styles.vide}>{etat.vide}</Text> : null}

        <View style={styles.pied} fixed>
          <Text>{entreprise.nom} — {etat.titre} — {new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeZone: "Africa/Douala" }).format(genereLe)}</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
