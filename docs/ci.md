# Despliegue automático

Cada push a **`master`** despliega **producción** y cada push a **`dev`**
despliega **desarrollo**, solo si antes pasa todo lo que prueba que lo viejo
sigue funcionando. Es `.github/workflows/pipeline.yml`, y corre las mismas
recetas de `just` que se corren a mano: el pipeline no tiene un camino propio.

![Del push a producción: un push a dev valida y despliega development; un PR hacia master solo valida; un merge a master valida, corre los flujos y las pantallas, y despliega producción. Si el despliegue o su smoke fallan, vuelve solo a la versión anterior.](assets/pipeline.svg)

## Los trabajos

| Trabajo | Qué hace | Si falla |
| :--- | :--- | :--- |
| **Qué cambió** | Decide qué trabajos tienen algo que probar (ver abajo) | — |
| **Backend** | `scripts/check-changed.sh <base> backend`: formato, lint, tipos, contrato y plantilla completos, y las pruebas que el cambio alcanza (en un push, todas); si cambió `uv.lock`, también `just py-audit` | Nada llega a AWS |
| **Frontend** | `scripts/check-changed.sh <base> web`: `just web-types-check` y `just web-check` completos; si cambió `package-lock.json`, también `just web-audit` | Nada llega a AWS |
| **Validaciones (check-all)** | La puerta: corre siempre y falla si algún trabajo, flujos incluidos, falló. Es la única que exige la protección de `master` | Nada llega a AWS |
| **Flujos y pantallas** · en PR y en `master`, no en `dev` | Levanta la pila local entera en el runner (moto, datos, API, workers y Vite) y corre `just verify` —dos usuarios de punta a punta, con integridad y aislamiento— y `just e2e`, que incluye `e2e-views`: todas las pantallas en teléfono y escritorio | Nada llega a AWS; los logs quedan como artefacto |
| **Desplegar y comprobar** | Despliega backend y web, corre el smoke contra lo desplegado (`smoke-prod`, que solo lee, en producción; `smoke` en desarrollo) y limpia las imágenes viejas de ECR | Vuelve sola a la versión anterior y la ejecución termina en rojo |

Los dos primeros corren **antes** de tocar AWS y contra el emulador: prueban el
código nuevo. El smoke prueba la API desplegada, así que va después, con la
reversión como red.

| Regla | Por qué |
| :--- | :--- |
| **Backend y web salen siempre juntos** | Una web publicada contra una API que aún no existe rompe la pantalla (pasó el 2026-09-01). |
| **Nunca dos a la vez en la misma rama, y nunca se cancelan a mitad** | Un despliegue cortado entre el backend y la web los deja desacompasados. |
| **Las e2e corren en el PR y otra vez tras el merge** | Un cambio de comportamiento que no toca el contrato (un saldo mal calculado) solo lo ve un flujo de punta a punta. En el PR se detecta antes de mezclar; tras el merge se prueba el commit resultante, antes de desplegar. Un PR de solo texto no las corre. |
| **Solo corre lo que el cambio toca** | Lo decide `scripts/select_tests.py`, el mismo en el PR y en el `pre-push` ([abajo](#qué-corre-con-cada-cambio)). |
| **Un cambio solo de texto no prueba ni despliega nada** | `.md` y `docs/`, salvo el contrato. La ejecución arranca igual —es lo que hace que la puerta responda— y los trabajos se saltan. Un archivo que ninguna regla nombra, en cambio, corre **todo**. |
| **Un push que toca código valida las dos mitades** | Despliega backend y web juntos, así que no puede subir una mitad que un push anterior en rojo no llegó a probar. La separación ahorra en los PR, donde ocurre casi todo. |
| **Un push solo de texto no despliega** | Ni las e2e ni el despliegue corren si no hay código nuevo. *Run workflow* corre todas las pruebas. |

## Qué corre con cada cambio

```bash
just check-changed                 # lo que aún no está en GitHub
just check-changed origin/master   # todo lo que la rama lleva sobre master
just check-changed auto --plan     # solo decir qué correría
```

Es lo mismo que corren el PR, contra `master`, y el hook `pre-push`, contra lo que la
rama ya tiene en GitHub (una rama nueva, contra `master`). El hook se activa una vez por
clon con `just hooks` o `just sync`. Incluye lo que aún no tiene commit. `just check-all` sigue probándolo todo.

Los chequeos baratos corren completos; **solo se eligen las pruebas de Python**. Las de
la web tardan un par de segundos y van siempre todas.

| Cambia | Corre |
| :--- | :--- |
| `src/` o `tests/` | Las pruebas que llegan a ese archivo por sus imports, y las guardianas si es `src/` |
| `integration_events.py` de un contexto | Además, las de los contextos que escuchan sus eventos |
| Un módulo de Python borrado o renombrado | Todo el backend |
| `frontend/` | La web |
| `docs/openapi.json` | Los chequeos del backend y la web |
| `infra/` | La plantilla y las guardianas |
| `scripts/` | Los chequeos del backend, sin pruebas |
| Dependencias de Python, `Dockerfile`, `tests/conftest.py` | Todo el backend |
| `justfile`, `.github/`, `.githooks/`, el propio selector | Los chequeos de las dos mitades y la prueba del selector: no cambian la aplicación |
| `.md`, el resto de `docs/` | Nada, salvo las pruebas que lean ese archivo |
| **Algo sin regla** | **Todo** |

**Las guardianas** prueban el armado entre módulos, que los imports no cuentan:
arranque de la API, handlers de Lambda, eventos y tablas. Están en `GUARDIANS`.

**Un contexto nuevo no se registra en ninguna parte:** el grafo se lee del código en
cada corrida. Basta con que sus eventos salgan de
`application/integration_events.py` con una fuente `finflow.<contexto>`, y con que
quien los escuche nombre esa fuente. Un **tipo de archivo** nuevo sí necesita una línea
en `RULES`; mientras no la tenga corre todo, y una prueba falla pidiéndola.

Las **auditorías** de dependencias solo corren cuando cambia su lockfile, tampoco en
*Run workflow*: un aviso publicado hoy no es culpa de este cambio. A mano, `just audit`.

## Cómo sabe a qué volver

![Desplegar, comprobar y volver: si el despliegue y el smoke pasan, se mueve la etiqueta deployed del entorno y se limpian las imágenes de ECR; si fallan y hay etiqueta, se despliega la versión etiquetada con el mismo script y se corre el smoke; la ejecución termina en rojo.](assets/rollback.svg)

- **La reversión usa el mismo script** (`scripts/ci/deploy.sh <entorno>
  ../previous`): no es un camino aparte que solo se ejercita el peor día.
- **La primera vez no hay etiqueta**, así que no hay a qué volver: un fallo
  solo deja la ejecución en rojo.
- **Aprovisionar no se revierte**, a propósito: crea o ajusta tablas y colas,
  nunca borra, y la versión anterior ignora lo que no conoce.

## Lo que hay que crear una vez

Todo en la cuenta `792884702854` y el repositorio `lStiven/finflow`.

| | Qué | Para qué |
| :--- | :--- | :--- |
| **1** | El proveedor OIDC de GitHub en AWS | GitHub pide credenciales temporales: **ninguna llave de AWS guardada en GitHub** |
| **2** | Un rol de AWS por entorno | Cada rol solo lo asume **su** entorno y **su** rama |
| **3** | Dos entornos en GitHub, con variables y secretos | Qué rol, qué cuenta de Cloudflare y qué `.env` usa cada uno |
| **4** | Recomendado: proteger `master` | PR obligatorio y la validación en verde |

### 1. El proveedor OIDC

Una sola vez por cuenta:

```bash
aws iam create-open-id-connect-provider \
  --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com
```

### 2. Un rol por entorno

Desarrollo y producción viven en la misma cuenta (ver Trabas en
`PROGRESS.md`), así que lo único que separa un push a `dev` de producción es
que cada rol solo lo puede asumir su entorno de GitHub. Las políticas de
confianza ya están escritas: `infra/iam/github-oidc-trust-production.json` y
`...-development.json`.

```bash
aws iam create-role --role-name finflow-deploy-github-production \
  --assume-role-policy-document file://infra/iam/github-oidc-trust-production.json
aws iam create-role --role-name finflow-deploy-github-development \
  --assume-role-policy-document file://infra/iam/github-oidc-trust-development.json
```

- **El `sub` lleva los ids numéricos** de la cuenta y del repo
  (`lStiven@25795990/finflow@1342916879`): si el repo se renombra o se recrea,
  el número cambia y AWS deja de confiar.
- **Cada política exige el entorno de GitHub *y* la rama** (`master` o `dev`):
  la misma cerradura del lado de AWS, por si la regla de GitHub cambia un día.
- **Permisos**: los mismos que tiene el usuario con el que despliegas ese
  entorno a mano, y además `FinflowDeployPublicImages`
  (`infra/iam/finflow-deploy-public-images-policy.json`), el login en ECR
  Public para no depender del cupo anónimo de la IP del runner. Va aparte
  porque `FinflowDeploy` ya está en el tope de tamaño de una política.

> [!WARNING]
> `infra/iam/finflow-deploy-policy.json` es la referencia, pero el 2026-09-15
> se comprobó que no es un espejo de lo adjunto. Copia las políticas del
> usuario real: es lo que evita descubrir un permiso faltante a mitad del
> primer despliegue.

### 3. Dos entornos en GitHub

En *Settings → Environments*, `production` y `development`:

| | `production` | `development` |
| :--- | :--- | :--- |
| **Deployment branches** | solo `master` | solo `dev` |
| **Variable `AWS_ROLE_ARN`** | el ARN de su rol | el ARN de su rol |
| **Variable `CLOUDFLARE_ACCOUNT_ID`** | `npx wrangler whoami` lo muestra | igual |
| **Secret `ENV_FILE`** | el contenido de `.env.production`, incluida `AWS_PROFILE` (el pipeline crea un perfil con ese nombre) | el de `.env.development` |
| **Secret `CLOUDFLARE_API_TOKEN`** | permiso *Cloudflare Pages: Edit* | igual |

### 4. Proteger `master`

*Settings → Rules → Rulesets* (o *Branches*): exigir un PR, que pase
**Validaciones (check-all)** y que la rama esté al día. **Solo esa**: es la
puerta y responde siempre, también en un PR de solo texto. No exijas *Backend*
ni *Frontend* ni *Flujos y pantallas* (se saltan según lo que cambie): un check exigido que no responde deja el PR esperando para siempre.

## Probarlo sin esperar un push

*Actions → Validar y desplegar → Run workflow*, eligiendo la rama. En local, lo
mismo que corre el trabajo de flujos:

```bash
scripts/ci/local-stack.sh start
just verify && just e2e
scripts/ci/local-stack.sh stop
```

Sin `.env`, el script arma uno con `scripts/ci/local-env.sh`: el ejemplo más
las dos claves que deja vacías a propósito (el secreto de los tokens, que se
genera en cada corrida, y una dirección de buzón que nadie lee).

## Lo que sigue siendo a mano

- **El webhook de Telegram y sus secretos en SSM**, una vez por entorno
  ([alerts.md](alerts.md#configurarlo)).
- **El tope del modelo en SSM**, una vez por entorno y **antes** del primer
  push que lo incluye: `just llm-limit-put development 20` antes de empujar a
  `dev`, y `just llm-limit-put production 20` antes de mezclar a `master`.

  > [!CAUTION]
  > El pipeline no puede detectar que falta: despliegue y smoke salen en verde,
  > y el primer correo que necesite el modelo acaba en la DLQ
  > ([deploy.md](deploy.md#el-tope-diario-del-modelo)).

- **Cualquier parámetro nuevo de SSM**: el pipeline despliega rutas, nunca
  crea valores.
- **Borrar recursos que ya no se usan**, como el índice viejo `by_user` de la
  tabla de notificaciones.
