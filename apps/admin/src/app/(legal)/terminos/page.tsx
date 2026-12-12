import type { Metadata } from "next";
import Link from "next/link";
import { D, LegalPage, type Seccion } from "@/components/legal";

export const metadata: Metadata = {
  title: "Términos de uso — Vyro",
  description: "Reglas para usar Vyro como pasajero o conductor: tarifa por puja, pago directo al conductor, cancelaciones, conducta, SOS y responsabilidades.",
};

const secciones: Seccion[] = [
  {
    id: "que-es",
    titulo: "Qué es Vyro",
    cuerpo: (
      <>
        <p>
          Vyro es una app que pone en contacto a pasajeros con conductores de taxi y mototaxi socios del Sindicato 24 de Septiembre. Vyro <strong>intermedia</strong>: no es una empresa de transporte y no conduce ningún vehículo.
        </p>
        <p>
          El viaje lo presta el conductor, que es socio del sindicato y responde por su vehículo, su licencia y su conducta. Responsable de la app: <D k="razonSocial" />, NIT <D k="nit" />, domicilio <D k="domicilio" />.
        </p>
      </>
    ),
  },
  {
    id: "cuenta",
    titulo: "Tu cuenta",
    cuerpo: (
      <ul>
        <li>Entras con tu cuenta de Google. Cuida el acceso a esa cuenta: lo que se haga con ella cuenta como hecho por ti.</li>
        <li>Debes dar datos verdaderos. Tu teléfono de contacto debe ser tuyo.</li>
        <li>Edad mínima: <D k="edadMinima" />.</li>
        <li>Tratamos tus datos como dice la <Link href="/privacidad/">Política de privacidad</Link>.</li>
        <li>Puedes eliminar tu cuenta cuando quieras: <Link href="/eliminar-cuenta/">Eliminar mi cuenta</Link>.</li>
      </ul>
    ),
  },
  {
    id: "tarifa",
    titulo: "Tarifa por puja",
    cuerpo: (
      <ul>
        <li>El pasajero ofrece una tarifa. La app sugiere una según la distancia y el tiempo, y no deja ofrecer menos del mínimo del tipo de vehículo y la zona.</li>
        <li>Los conductores pueden aceptar esa tarifa o proponer otra. El pasajero elige la oferta que quiere.</li>
        <li>Los pedidos y las ofertas vencen si nadie los acepta a tiempo.</li>
        <li>Las tarifas mínimas son definidas por el sindicato y pueden cambiar.</li>
        <li>Cuando el pasajero acepta una oferta, esa es la tarifa del viaje.</li>
        <li>Costo del servicio para el conductor: <D k="costoConductor" />.</li>
      </ul>
    ),
  },
  {
    id: "pago",
    titulo: "Pago directo al conductor",
    cuerpo: (
      <ul>
        <li>El pasajero paga <strong>directamente al conductor</strong>, en efectivo o con el QR de su banco, al terminar el viaje.</li>
        <li><strong>Vyro no procesa ni confirma pagos.</strong> No recibe, retiene ni devuelve dinero.</li>
        <li>El conductor indica en la app si cobró en efectivo o con QR. Es solo su declaración. No es un comprobante de pago.</li>
        <li>Cualquier reclamo por un pago se resuelve entre pasajero y conductor. El sindicato puede ayudar a mediar.</li>
      </ul>
    ),
  },
  {
    id: "cancelaciones",
    titulo: "Cancelaciones",
    cuerpo: (
      <ul>
        <li>El pasajero puede cancelar un pedido o un viaje antes de que empiece. El conductor puede cancelar un viaje asignado. Puedes indicar el motivo.</li>
        <li>No se puede cancelar un viaje que ya está en curso. Si hay un problema, usa el botón SOS o llama al sindicato.</li>
        <li>Si un viaje queda abierto sin terminar por mucho tiempo, el sistema o un administrador del sindicato puede cerrarlo. Un viaje cerrado así no suma ganancias.</li>
        <li>El sindicato puede revisar a quien cancela muchas veces sin motivo.</li>
      </ul>
    ),
  },
  {
    id: "conducta",
    titulo: "Conducta",
    cuerpo: (
      <>
        <p>Pasajeros y conductores deben tratarse con respeto. No se permite:</p>
        <ul>
          <li>Acosar, amenazar, discriminar o agredir.</li>
          <li>Dar datos falsos, falsear la ubicación o usar la cuenta de otra persona.</li>
          <li>Usar el botón SOS sin una emergencia real.</li>
          <li>Subir documentos que no son tuyos o están alterados.</li>
          <li>Usar los datos de la otra persona (teléfono, ubicación) para algo distinto del viaje.</li>
          <li>El conductor debe tener vigentes SOAT e inspección, y respetar el PIN de abordaje y las normas de tránsito.</li>
        </ul>
      </>
    ),
  },
  {
    id: "sos",
    titulo: "Botón SOS",
    cuerpo: (
      <ul>
        <li>El SOS <strong>avisa al sindicato</strong> y le envía tu ubicación si el teléfono la tiene. No llama a la policía ni a una ambulancia.</li>
        <li>Si estás en peligro, <strong>llama al 110</strong>. La app te ofrece hacerlo después de pulsar SOS.</li>
        <li>El sindicato no garantiza una respuesta inmediata. Un aviso solo llega si algún administrador tiene la app y los avisos activados, o está mirando el panel.</li>
      </ul>
    ),
  },
  {
    id: "calificaciones",
    titulo: "Calificaciones",
    cuerpo: (
      <ul>
        <li>Al terminar un viaje, pasajero y conductor pueden calificarse con estrellas y un comentario. Hay 7 días para hacerlo.</li>
        <li>Califica con honestidad. No se permiten insultos ni datos personales en los comentarios.</li>
        <li>La persona calificada ve su promedio, no quién la calificó ni el comentario. El sindicato sí puede leer los comentarios.</li>
      </ul>
    ),
  },
  {
    id: "suspension",
    titulo: "Suspensión",
    cuerpo: (
      <ul>
        <li>El sindicato puede rechazar una solicitud de conductor, o suspender o quitar una cuenta, si incumples estos términos, tus documentos vencen o hay una denuncia grave.</li>
        <li>No se suspende a un conductor en medio de un viaje.</li>
        <li>Si crees que fue un error, escribe a <D k="correo" />.</li>
      </ul>
    ),
  },
  {
    id: "enlace-viaje",
    titulo: "Datos del conductor en el enlace de viaje",
    cuerpo: (
      <>
        <p>
          El pasajero puede compartir su viaje con un enlace. <strong>Si eres conductor, al usar Vyro aceptas</strong> que quien tenga ese enlace vea, mientras el viaje dura:
        </p>
        <ul>
          <li>tu nombre de pila,</li>
          <li>la placa y los datos de tu vehículo,</li>
          <li>tu número de socio,</li>
          <li>tu ubicación en el mapa.</li>
        </ul>
        <p>
          Es para que el familiar del pasajero reconozca el taxi y lo siga. El enlace deja de funcionar 12 horas después de crearse, o 2 horas después de que termina el viaje. Detalles en la <Link href="/privacidad/#enlace">Política de privacidad</Link>.
        </p>
      </>
    ),
  },
  {
    id: "responsabilidad",
    titulo: "Responsabilidad",
    cuerpo: (
      <>
        <ul>
          <li>El conductor responde por el viaje y por su vehículo. Vyro y el sindicato no son los transportistas.</li>
          <li>Vyro se ofrece «como está». Puede fallar, quedar sin conexión o tardar en avisar.</li>
          <li>No garantizamos que haya conductores disponibles ni cuánto tardarán.</li>
          <li>El sindicato revisa los documentos de los conductores antes de aprobarlos, pero no puede garantizar su conducta.</li>
        </ul>
        <p>
          <strong>Alcance y límites de la responsabilidad:</strong> <D k="leyAplicable" />
        </p>
      </>
    ),
  },
  {
    id: "cambios",
    titulo: "Cambios en estos términos",
    cuerpo: (
      <p>
        Podemos cambiar estos términos. Publicamos aquí la versión nueva con su fecha y te avisamos en la app si el cambio es importante. Si sigues usando Vyro después, aceptas la versión nueva.
      </p>
    ),
  },
  {
    id: "ley",
    titulo: "Ley aplicable y contacto",
    cuerpo: (
      <ul>
        <li>Normas aplicables: <D k="leyAplicable" />.</li>
        <li>Ciudad y juzgados competentes: <D k="jurisdiccion" />.</li>
        <li>Contacto: <D k="correo" /> · <D k="telefono" /> · WhatsApp <D k="whatsapp" />.</li>
      </ul>
    ),
  },
];

export default function Terminos() {
  return (
    <LegalPage
      actual="Términos de uso"
      titulo="Términos de uso"
      intro={<p>Estas reglas valen para quien usa Vyro como pasajero o como conductor. Al continuar con tu cuenta aceptas estos términos y la <Link href="/privacidad/">Política de privacidad</Link>.</p>}
      secciones={secciones}
    />
  );
}
