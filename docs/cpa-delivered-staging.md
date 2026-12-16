# CPA livré — extension Next.js du CRM
Intégration préproduction, sans données ni secrets dans le code. Entrée /admin/cpa-delivered (protégée par le proxy admin existant), endpoint /api/admin/cpa-delivered. Appels API lecture seule au chargement/actualisation du rapport. Réutilise hv_cod_orders pour preuves Bosta existantes; aucune migration ni écriture. Ne remplace pas le webhook Bosta. Le nombre de dossiers Bosta n'est pas le dénominateur CPA.

## Configuration Vercel
Variables sensibles côté serveur (Preview d'abord) :
- HV_CPA_SHOPIFY_TOKEN, HV_CPA_SHOPIFY_VERSION (Admin API read_orders/read_all_orders selon date, accès autorisé aux données de parcours);
- SHOPIFY_SHOP_DOMAIN (déjà configuré, vérifier le canonical myshopify.com);
- HV_CPA_META_TOKEN (ads_read), HV_CPA_META_VERSION, HV_CPA_META_ACCOUNTS (IDs numériques séparés par virgules);
- HV_CPA_GOOGLE_CLIENT_ID, HV_CPA_GOOGLE_CLIENT_SECRET, HV_CPA_GOOGLE_REFRESH_TOKEN, HV_CPA_GOOGLE_DEVELOPER_TOKEN, HV_CPA_GOOGLE_VERSION, HV_CPA_GOOGLE_ACCOUNTS, HV_CPA_GOOGLE_MCC si applicable;
- HV_CPA_TIKTOK_TOKEN, HV_CPA_TIKTOK_ACCOUNTS, HV_CPA_TIKTOK_TIMEZONE=Africa/Cairo, HV_CPA_TIKTOK_CURRENCY=EGP (vérifier compte);
- HV_CPA_CAMPAIGN_PRODUCTS : JSON { "meta:123:456":"gid://shopify/Product/789" } (exemple fictif).
- HV_CPA_COVERAGE_VALIDATED : laisser absent jusqu'à audit de couverture complet et contrôle historique Bosta/retours, devises/fuseaux et attribution.

Vérifier les limites de pagination, la durée du rapport et les quotas Vercel. Maximum 32 jours par demande; en cas de limite/API indisponible la source est signalée non complète. Le calcul masque les CPA lorsque couverture non validée. Source Shopify secondaire DELIVERED avec transporteur Bosta; la preuve directe Bosta nécessite état 45 + tracking exact sur une commande mono-colis. Les retours futurs révisent la cohorte; global blended inclut les commandes non attribuées. Les campagnes non mappées bloquent les CPA par produit. Les UTM non payantes/non reconnues empêchent le CPA par plateforme fiable. Les IDs produits sont affichés pour éviter les fausses associations.

En phase suivante : snapshot PostgreSQL et cron après validation des quotas, historique Bosta, échantillon de commandes et permissions de chaque API. Aucun abonnement additionnel prévu; coûts/quota infra existante à vérifier. Ne pas publier de tokens, IDs réels ou données de commandes dans le dépôt.
Tests locaux : node --experimental-strip-types --test tests/cpa-delivered.test.mjs.
