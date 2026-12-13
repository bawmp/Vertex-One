import { describe, expect, test } from "vitest";
import {
  debutMoisDouala, derniersMois, etapeLaPlusFaible, moisDeDouala, moisPrecedent, moisSuivant, moisValide, moyenne, passages, pourcentage, ratioValeurCac, simuler, variation, verdictValeurCac,
} from "@/lib/indicateurs/calcul";

describe("Indicateurs commerciaux — règles pures", () => {
  test("pourcentage : un chiffre après la virgule, nul sans total (jamais de division par zéro)", () => {
    expect(pourcentage(40, 5000)).toBe(0.8);
    expect(pourcentage(250, 5000)).toBe(5);
    expect(pourcentage(1, 3)).toBe(33.3);
    expect(pourcentage(5, 0)).toBeNull();
    expect(pourcentage(null, 10)).toBeNull();
    expect(pourcentage(10, null)).toBeNull();
  });

  test("variation : relative au mois précédent, nulle quand on ne peut pas comparer", () => {
    expect(variation(120, 100)).toBe(20);
    expect(variation(80, 100)).toBe(-20);
    expect(variation(100, 100)).toBe(0);
    expect(variation(50, 0)).toBeNull();
    expect(variation(null, 100)).toBeNull();
    expect(variation(100, null)).toBeNull();
  });

  test("moyenne arrondie (panier moyen, CAC) et nulle sans dénominateur", () => {
    expect(moyenne(600000, 40)).toBe(15000);
    expect(moyenne(200000, 40)).toBe(5000);
    expect(moyenne(10, 3)).toBe(3);
    expect(moyenne(100, 0)).toBeNull();
    expect(moyenne(null, 5)).toBeNull();
  });

  test("mois : validation, voisins, début à minuit heure de Douala, liste des derniers mois", () => {
    expect(moisValide("2026-11")).toBe(true);
    for (const ko of ["2026-13", "2026-00", "26-11", "2026-1", "", null, undefined, 202611]) expect(moisValide(ko)).toBe(false);
    expect(moisPrecedent("2026-01")).toBe("2025-12");
    expect(moisPrecedent("2026-11")).toBe("2026-10");
    expect(moisSuivant("2026-12")).toBe("2027-01");
    expect(moisSuivant("2026-02")).toBe("2026-03");
    expect(debutMoisDouala("2026-11").toISOString()).toBe("2026-10-31T23:00:00.000Z");
    expect(derniersMois("2026-02", 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(derniersMois("2026-11", 12)[0]).toBe("2025-12");
  });

  test("le mois de Douala change une heure avant l'UTC (23 h UTC = minuit à Douala)", () => {
    expect(moisDeDouala(new Date("2026-11-30T22:59:00Z"))).toBe("2026-11");
    expect(moisDeDouala(new Date("2026-11-30T23:00:00Z"))).toBe("2026-12");
    expect(moisDeDouala(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01");
  });

  test("entonnoir du cours : 1 000 visiteurs → 100 → 30 → 10, et l'étape la plus faible", () => {
    const p = passages([
      { cle: "visiteurs", nombre: 1000 },
      { cle: "leads", nombre: 100 },
      { cle: "qualifies", nombre: 30 },
      { cle: "clients", nombre: 10 },
    ]);
    expect(p.map((x) => x.taux)).toEqual([10, 30, 33.3]);
    expect(p.map((x) => x.perdus)).toEqual([900, 70, 20]);
    expect(etapeLaPlusFaible(p)).toMatchObject({ de: "visiteurs", vers: "leads", taux: 10 });
  });

  test("une étape inconnue (visiteurs non saisis) donne un passage inconnu, jamais un faux zéro", () => {
    const p = passages([
      { cle: "visiteurs", nombre: null },
      { cle: "leads", nombre: 12 },
      { cle: "qualifies", nombre: 6 },
      { cle: "clients", nombre: 3 },
    ]);
    expect(p[0]).toMatchObject({ taux: null, perdus: null });
    expect(p[1].taux).toBe(50);
    expect(etapeLaPlusFaible(p)).toMatchObject({ de: "leads", vers: "qualifies", taux: 50 }); // à égalité, la première étape affectée
    expect(etapeLaPlusFaible(passages([{ cle: "visiteurs", nombre: null }, { cle: "leads", nombre: null }]))).toBeNull();
  });

  test("règle de santé du cours : valeur d'un client ≥ 3 × coût d'acquisition (45 000 ÷ 5 000 = 9 ; 13 500 ÷ 5 000 = 2,7)", () => {
    expect(ratioValeurCac(45000, 5000)).toBe(9);
    expect(ratioValeurCac(13500, 5000)).toBe(2.7);
    expect(verdictValeurCac(9)).toBe("SAIN");
    expect(verdictValeurCac(3)).toBe("SAIN");
    expect(verdictValeurCac(2.7)).toBe("SOUS_LA_REGLE");
    expect(ratioValeurCac(45000, 0)).toBeNull();
    expect(ratioValeurCac(null, 5000)).toBeNull();
    expect(verdictValeurCac(null)).toBe("INCONNU");
  });

  test("« Et si… ? » : mêmes règles que les indicateurs réels (1 000 visiteurs × 0,8 % × 15 000 FCFA, 40 000 FCFA de publicité)", () => {
    const base = { visiteurs: 1000, tauxConversion: 0.8, panierMoyen: 15000, depensesMarketing: 40000, valeurClient: 45000 };
    expect(simuler(base)).toEqual({ nouveauxClients: 8, chiffreAffaires: 120000, cac: 5000, ratio: 9, verdict: "SAIN" });
    // un meilleur taux de conversion : plus de clients, un coût d'acquisition plus bas
    expect(simuler({ ...base, tauxConversion: 1.6 })).toMatchObject({ nouveauxClients: 16, chiffreAffaires: 240000, cac: 2500, ratio: 18 });
    // plus de publicité sans plus de conversion : le coût d'un client monte, le ratio passe sous la règle des 3
    expect(simuler({ ...base, depensesMarketing: 200000 })).toMatchObject({ cac: 25000, ratio: 1.8, verdict: "SOUS_LA_REGLE" });
    // aucun client : jamais de division par zéro
    expect(simuler({ ...base, tauxConversion: 0 })).toEqual({ nouveauxClients: 0, chiffreAffaires: 0, cac: null, ratio: null, verdict: "INCONNU" });
    // valeur d'un client inconnue : pas de verdict
    expect(simuler({ ...base, valeurClient: null }).verdict).toBe("INCONNU");
  });
});
