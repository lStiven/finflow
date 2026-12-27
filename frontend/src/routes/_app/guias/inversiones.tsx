import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Ban, Coins, Percent, Plus, TrendingUp } from "lucide-react";
import type { ReactNode } from "react";
import { buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Case, GuideIndex, Never, Note, Section } from "@/guides/parts";
import { cn } from "@/lib/cn";

export const Route = createFileRoute("/_app/guias/inversiones")({
  component: InvestmentsGuide,
});

/**
 * Why an investment needs data no bank alert carries, and what each field is.
 *
 * Every claim matches a rule the backend enforces: a guide that promises what
 * the API refuses is worse than no guide.
 */
function InvestmentsGuide() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <header className="flex flex-col gap-4">
        <Link
          to="/guias"
          className="press -my-2 flex min-h-11 items-center gap-1.5 self-start text-muted text-xs hover:text-text"
        >
          <ArrowLeft className="size-3.5" />
          Guías
        </Link>

        <div>
          <h1 className="font-semibold text-2xl tracking-tight">Inversiones</h1>
          <p className="mt-1.5 text-muted text-sm leading-relaxed">
            Una inversión cambia de valor sin que nadie mueva plata, y ninguna alerta
            del banco lo cuenta. Esta guía explica qué datos darle a Finflow y para qué
            sirve cada uno.
          </p>
        </div>
      </header>

      <GuideIndex
        titles={[
          "Dos clases de inversión",
          "Qué se te pide, y por qué",
          "Qué pasa después",
          "Lo que Finflow no calcula",
        ]}
      />

      <Section
        icon={TrendingUp}
        title="Dos clases de inversión"
        lead="Solo una de las dos se puede calcular."
      >
        <p>
          Las dos <strong className="text-text">suman a tu patrimonio</strong> como
          cualquier cuenta de ahorros, y lo que rinden entra como un ingreso más.
        </p>

        <Case title="Con tasa pactada — un CDT, una cuenta remunerada">
          Cada corte abona el rendimiento y descuenta lo que retengan. La{" "}
          <strong className="text-text">retención en la fuente</strong> se registra como
          un cobro “% sobre el rendimiento” —el 4 % de lo que ganó, no del saldo—.
        </Case>

        <Case title="Sin tasa — acciones, un fondo cuyo valor se mueve">
          No hay fórmula que valga. Deja la tasa vacía y usa{" "}
          <strong className="text-text">“¿Cuánto vale hoy?”</strong> cuando quieras: la
          diferencia contra lo registrado queda como un movimiento de valoración. Así se
          distingue lo que <em>aportaste</em> de lo que <em>ganaste</em>, que es justo
          lo que se pierde si solo corriges el saldo.
        </Case>
      </Section>

      <Section
        icon={Percent}
        title="Qué se te pide, y por qué"
        lead="Todo está en el certificado o en el extracto."
      >
        <FieldNote name="Tasa">
          El porcentaje pactado, escrito tal cual: si dice 10,5, escribe{" "}
          <code className="text-text">10.5</code>. Al lado eliges cómo está expresada, y
          eso <strong className="text-text">no es un detalle</strong>: 10,5 %{" "}
          <em>efectivo anual</em> rinde menos cada mes que 10,5 % <em>nominal anual</em>
          .
        </FieldNote>

        <FieldNote name="Fecha de apertura">
          Cuándo pusiste la plata. Marca el arranque del primer periodo.
        </FieldNote>

        <FieldNote name="Día de corte">
          El día del mes en que te abonan los rendimientos.
        </FieldNote>

        <FieldNote name="Vencimiento">
          Opcional. Un CDT deja de rendir ese día: después no se abona nada más.
        </FieldNote>

        <FieldNote name="Retenciones y comisiones">
          Lo que te descuentan en cada corte, con el nombre que aparece en tu extracto.{" "}
          <strong className="text-text">Dos no pueden llamarse igual</strong>: cada una
          se registra una vez por corte bajo su nombre, así que la segunda nunca se
          descontaría.
        </FieldNote>
      </Section>

      <Section
        icon={Coins}
        title="Qué pasa después"
        lead="El rendimiento se vuelve movimientos, como todo lo demás."
      >
        <p>
          Cuando cierra un corte y pulsas{" "}
          <strong className="text-text">Actualizar</strong>, Finflow registra{" "}
          <strong className="text-text">un movimiento por el rendimiento</strong> y uno
          por cada retención, con su nombre. No es un número que aparece de la nada: es
          una fila que puedes abrir y entender.
        </p>
        <Note>
          Se puede pulsar cuantas veces quieras: cada abono se identifica por su cuenta
          y su periodo, así que un corte ya abonado no se abona dos veces.
        </Note>
      </Section>

      <Section
        icon={Ban}
        title="Lo que Finflow no calcula"
        lead="Más corto, e igual de importante."
      >
        <ul className="flex flex-col gap-2.5">
          <Never>
            <strong className="text-text">
              El precio de una acción o de un fondo.
            </strong>{" "}
            No se consulta en ninguna parte: lo escribes tú.
          </Never>
          <Never>
            <strong className="text-text">Intereses de tarjetas de crédito.</strong>{" "}
            Dependen de cuánto del extracto quedó sin pagar, y eso no llega en ninguna
            alerta. Si te los cobran, regístralos a mano.
          </Never>
          <Never>
            La tabla que ves es una <strong className="text-text">proyección</strong>: a
            la tasa que registraste y sin contar aportes nuevos.
          </Never>
        </ul>
      </Section>

      <Card
        glow="accent"
        lift={false}
        className="flex flex-col gap-4 sm:flex-row sm:items-center"
      >
        <div className="min-w-0 flex-1">
          <h2 className="font-medium">¿Tienes una inversión por registrar?</h2>
          <p className="mt-1 text-muted text-sm">
            Créala como cuenta, y desde su tarjeta entras a registrar las condiciones.
          </p>
        </div>
        <Link to="/cuentas/nueva" className={cn(buttonClass(), "shrink-0")}>
          <Plus className="size-4" />
          Crear una cuenta
        </Link>
      </Card>
    </div>
  );
}

function FieldNote({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="border-line/70 border-l-2 pl-4">
      <p className="font-medium text-sm text-text">{name}</p>
      <p className="mt-1">{children}</p>
    </div>
  );
}
