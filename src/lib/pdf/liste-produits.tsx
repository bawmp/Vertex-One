import { Document, Page, View, Text, Image, StyleSheet } from "@react-pdf/renderer";
import { formaterFCFAPourPDF } from "@/lib/facturation/calcul";
import { nomAvecVariante, type LigneListe, type OptionsListe } from "@/lib/produits/liste-imprimable";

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
  droite: { textAlign: "right", fontSize: 8, color: STONE_500, lineHeight: 1.5 },
  titresColonnes: { flexDirection: "row", backgroundColor: MARINE, color: "#ffffff", paddingVertical: 5, paddingHorizontal: 4, fontWeight: 700, fontSize: 8 },
  ligne: { flexDirection: "row", paddingVertical: 4, paddingHorizontal: 4, borderBottom: `1px solid ${STONE_200}` },
  description: { fontSize: 7.5, color: STONE_500, marginTop: 1 },
  vide: { marginTop: 24, textAlign: "center", color: STONE_500 },
  pied: { position: "absolute", bottom: 22, left: 36, right: 36, flexDirection: "row", justifyContent: "space-between", fontSize: 7, color: STONE_500 },
});

export type ListeProduitsPDFProps = {
  entreprise: { nom: string; niu: string | null };
  logoUrl: string | null;
  lignes: LigneListe[];
  options: OptionsListe;
  libelles: { titre: string; produit: string; code: string; stock: string; achat: string; vente: string; edite: string; nombre: string; aucun: string };
  genereLe: Date;
};

/** La liste des produits en PDF : mêmes données et mêmes colonnes que l'écran d'impression (voir `liste-imprimable.ts`). */
export function ListeProduitsPDF({ entreprise, logoUrl, lignes, options, libelles, genereLe }: ListeProduitsPDFProps) {
  const colonne = (largeur: number) => ({ width: largeur, paddingHorizontal: 3 });
  return (
    <Document title={`${libelles.titre} — ${entreprise.nom}`} author="Vertex One">
      <Page size="A4" style={styles.page}>
        <View style={styles.entete}>
          <View style={styles.gauche}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- composant Image de react-pdf, sans attribut alt */}
            {logoUrl ? <Image src={logoUrl} style={styles.logo} /> : null}
            <View>
              <Text style={styles.nom}>{entreprise.nom}</Text>
              <Text style={styles.titre}>{libelles.titre}</Text>
            </View>
          </View>
          <View style={styles.droite}>
            <Text>{libelles.edite}</Text>
            <Text>{libelles.nombre}</Text>
            {entreprise.niu ? <Text>NIU {entreprise.niu}</Text> : null}
          </View>
        </View>

        <View style={styles.titresColonnes} fixed>
          <Text style={{ flex: 1, paddingHorizontal: 3 }}>{libelles.produit}</Text>
          {options.code ? <Text style={colonne(92)}>{libelles.code}</Text> : null}
          {options.stock ? <Text style={{ ...colonne(54), textAlign: "right" }}>{libelles.stock}</Text> : null}
          {options.achat ? <Text style={{ ...colonne(74), textAlign: "right" }}>{libelles.achat}</Text> : null}
          <Text style={{ ...colonne(78), textAlign: "right" }}>{libelles.vente}</Text>
        </View>

        {lignes.map((l) => (
          <View key={l.id} style={styles.ligne} wrap={false}>
            <View style={{ flex: 1, paddingHorizontal: 3 }}>
              <Text style={{ fontWeight: 700 }}>{nomAvecVariante(l)}</Text>
              {options.description && l.description ? <Text style={styles.description}>{l.description}</Text> : null}
            </View>
            {options.code ? <Text style={colonne(92)}>{l.codeBarres ?? ""}</Text> : null}
            {options.stock ? <Text style={{ ...colonne(54), textAlign: "right" }}>{l.stock ?? "—"}</Text> : null}
            {options.achat ? <Text style={{ ...colonne(74), textAlign: "right" }}>{formaterFCFAPourPDF(l.prixAchat)}</Text> : null}
            <Text style={{ ...colonne(78), textAlign: "right", fontWeight: 700 }}>{formaterFCFAPourPDF(l.prixVente)}</Text>
          </View>
        ))}
        {lignes.length === 0 ? <Text style={styles.vide}>{libelles.aucun}</Text> : null}

        <View style={styles.pied} fixed>
          <Text>{entreprise.nom} — {libelles.titre} — {new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeZone: "Africa/Douala" }).format(genereLe)}</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
