# Korban comme module de planificationfinanciereci.com

Korban tourne à part (ex. `https://stock.planificationfinanciereci.com`) avec sa propre base PostgreSQL.
Le site de planification financière reste maître des comptes clients et des abonnements :
il ouvre Korban par un lien signé, sans redemander de mot de passe.

## Fonctionnement

1. Le client clique sur « Stock et caisse » dans le menu du site.
2. Le serveur du site crée un jeton JWT signé HS256 avec le secret partagé `SSO_SHARED_SECRET`.
3. Le navigateur est envoyé vers `https://stock.planificationfinanciereci.com/sso#token=<jeton>`.
   Le jeton est dans le fragment (`#`) : il n'est jamais envoyé aux serveurs ni écrit dans leurs journaux.
4. Korban vérifie le jeton (signature, émetteur, audience, durée de 5 minutes au plus, usage unique),
   crée l'utilisateur et l'entreprise à la première visite, puis ouvre le tableau de bord.

## Contenu du jeton

| Champ | Obligatoire | Valeur |
|---|---|---|
| `iss` | oui | `planificationfinanciereci` (ou la valeur de `SSO_ISSUER`) |
| `aud` | oui | `korban` |
| `iat`, `exp` | oui | `exp` au plus 300 secondes après `iat` |
| `jti` | oui | identifiant unique (UUID), un jeton ne sert qu'une fois |
| `sub` | oui | identifiant de l'utilisateur sur le site |
| `email`, `name` | oui | e-mail et nom complet |
| `company.id`, `company.name` | oui | identifiant et nom de l'entreprise du client sur le site |
| `company.sector` | non | `FOOD_RETAIL`, `GENERAL_RETAIL`, `WAREHOUSE`, `RESTAURANT`, `PHARMACY`, `CLINIC` |
| `company.fiscalRegime` | non | `ENTREPRENANT`, `MICRO`, `SIMPLIFIED`, `NORMAL` |
| `role` | non | pour un collègue : `SITE_MANAGER`, `STOREKEEPER`, `CASHIER`, `ACCOUNTANT`. Le premier utilisateur d'une entreprise en devient propriétaire. |
| `locale` | non | `fr`, `en` ou `ar` |
| `access.plan`, `access.until` | non | offre Korban accordée (`ESSENTIEL`, `PRO`, `ENTREPRISE`) et date de fin ISO. Sans `access`, Korban applique son essai de 14 jours. |

## Message à donner à l'agent Emergent

```
Ajoute un module « Stock et caisse » à l'application. Il est fourni par une application séparée, Korban,
hébergée à l'adresse définie par la variable KORBAN_URL (ex. https://stock.planificationfinanciereci.com).

Backend (FastAPI) :
- Ajoute la dépendance PyJWT.
- Variables d'environnement : KORBAN_URL et KORBAN_SSO_SECRET (je fournis la valeur, ne la mets jamais dans le code ni côté navigateur).
- Crée la route POST /api/korban/sso-link, réservée à un utilisateur connecté. Elle renvoie {"url": "<KORBAN_URL>/sso#token=<jeton>"}
  où le jeton est un JWT HS256 signé avec KORBAN_SSO_SECRET contenant :
  iss="planificationfinanciereci", aud="korban", iat=maintenant, exp=maintenant+120 secondes, jti=uuid4,
  sub=<id de l'utilisateur>, email, name=<nom complet>,
  company={"id": <id de l'entreprise ou, à défaut, de l'utilisateur>, "name": <nom de l'entreprise>},
  locale="fr".
  Si l'utilisateur a un abonnement actif qui donne droit au module, ajoute
  access={"plan": "PRO", "until": <date de fin de son abonnement au format ISO 8601>}.

Frontend (React) :
- Ajoute « Stock et caisse » au menu principal. Au clic, appelle POST /api/korban/sso-link puis fais
  window.location.href = url (dans le même onglet, pas de pop-up).

Ne modifie rien d'autre dans l'application.
```

## Exemple de code (Python)

```python
import time, uuid, jwt, os

def korban_link(user, company, plan=None, until=None):
    now = int(time.time())
    claims = {
        "iss": "planificationfinanciereci", "aud": "korban",
        "iat": now, "exp": now + 120, "jti": str(uuid.uuid4()),
        "sub": str(user.id), "email": user.email, "name": user.full_name,
        "company": {"id": str(company.id), "name": company.name},
        "locale": "fr",
    }
    if plan and until:
        claims["access"] = {"plan": plan, "until": until.isoformat()}
    token = jwt.encode(claims, os.environ["KORBAN_SSO_SECRET"], algorithm="HS256")
    return f'{os.environ["KORBAN_URL"]}/sso#token={token}'
```

## Sécurité

- Le secret partagé fait au moins 32 caractères et n'existe que sur les deux serveurs.
- Un compte Korban créé directement avec le même e-mail n'est jamais rattaché automatiquement.
- Chaque connexion est tracée dans le journal d'audit de l'entreprise (`auth.sso`).
