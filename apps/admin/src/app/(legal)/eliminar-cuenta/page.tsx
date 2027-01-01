import type { Metadata } from "next";
import Link from "next/link";
import { D, LegalPage, type Seccion } from "@/components/legal";

export const metadata: Metadata = {
  title: "Eliminar mi cuenta de Vyro",
  description: "Cómo eliminar tu cuenta de Vyro desde la app o sin ella, qué datos se borran y cuáles se conservan.",
};

const secciones: Seccion[] = [
  {
    id: "app",
    titulo: "Eliminar la cuenta desde la app",
    cuerpo: (
      <>
        <ol>
          <li>Abre Vyro e inicia sesión.</li>
          <li>Entra a <strong>Perfil</strong>.</li>
          <li>Toca <strong>Eliminar cuenta</strong>.</li>
          <li>Lee el aviso y toca <strong>Eliminar mi cuenta</strong>.</li>
        </ol>
        <p>Se elimina al instante y no se puede deshacer. No puedes eliminarla si tienes un viaje en curso o pedido: termínalo o cancélalo antes.</p>
      </>
    ),
  },
  {
    id: "sin-app",
    titulo: "Pedirlo sin la app",
    cuerpo: (
      <>
        <p>Si ya no tienes la app o no puedes entrar, pide la eliminación al sindicato:</p>
        <ol>
          <li>Escribe a <D k="correo" /> o por WhatsApp a <D k="whatsapp" />.</li>
          <li>Pon el asunto «Eliminar mi cuenta de Vyro».</li>
          <li>Indica el correo de la cuenta de Google con la que entrabas y tu nombre.</li>
          <li>El sindicato comprueba que la cuenta es tuya y la elimina. Respuesta en <D k="plazoRespuesta" />.</li>
        </ol>
        <p>Se borra lo mismo que desde la app.</p>
      </>
    ),
  },
  {
    id: "borra",
    titulo: "Qué se borra",
    cuerpo: (
      <ul>
        <li>Tu nombre, tu correo y tu teléfono de contacto.</li>
        <li>Tu acceso con Google: ya no puedes entrar con esa cuenta, y tus sesiones se cierran. Si vuelves a entrar con la misma cuenta de Google, se crea una cuenta nueva y vacía.</li>
        <li>Tu contacto de confianza (el nombre y teléfono de esa persona).</li>
        <li>Los códigos de avisos de tu teléfono y los avisos pendientes.</li>
        <li>Los comentarios que escribiste en viajes y calificaciones.</li>
        <li>
          Si eras conductor:
          <ul>
            <li>fotos de documentos (licencia, CI, RUAT, SOAT, inspección, vehículo, selfie) y sus registros,</li>
            <li>tu QR de cobro,</li>
            <li>tu número de CI, de licencia y de socio,</li>
            <li>el nombre del dueño del vehículo,</li>
            <li>tu última ubicación.</li>
          </ul>
          Dejas de ser conductor del sindicato.
        </li>
      </ul>
    ),
  },
  {
    id: "conserva",
    titulo: "Qué se conserva y por qué",
    cuerpo: (
      <>
        <p>
          Se conservan, <strong>sin tu nombre</strong>, estos registros que el sindicato guarda por seguridad y para resolver reclamos:
        </p>
        <ul>
          <li>Los viajes: origen, destino, direcciones, tarifa y fechas. El recorrido punto por punto se borra a los 30 días.</li>
          <li>Las ofertas y los mensajes rápidos de esos viajes.</li>
          <li>Las calificaciones (las estrellas).</li>
          <li>Las alertas SOS y su ubicación.</li>
          <li>El registro de que la cuenta fue eliminada.</li>
          <li>Si eras conductor: los datos del vehículo (placa, marca, modelo, color, año, RUAT) y el número interno de tu cuenta.</li>
        </ul>
        <p>
          Estos registros ya no llevan tu nombre, pero las direcciones y el vehículo podrían permitir reconocerte. Cuánto tiempo los conserva el sindicato: <D k="plazoConservacion" />.
        </p>
        <p>
          Lo que ya viste o compartiste antes no se puede recoger: por ejemplo, un enlace de viaje que mandaste (deja de funcionar solo a las 2 horas de terminar el viaje) o un mensaje de WhatsApp.
        </p>
      </>
    ),
  },
  {
    id: "google",
    titulo: "Tu cuenta de Google",
    cuerpo: (
      <p>
        Eliminar tu cuenta de Vyro no borra tu cuenta de Google. Si además quieres quitar el permiso que le diste a Vyro, hazlo en la configuración de tu cuenta de Google, en «Seguridad», «Tus conexiones con apps y servicios de terceros».
      </p>
    ),
  },
  {
    id: "mas",
    titulo: "Más información",
    cuerpo: (
      <p>
        Todo sobre tus datos está en la <Link href="/privacidad/">Política de privacidad</Link>. Reglas de uso: <Link href="/terminos/">Términos de uso</Link>.
      </p>
    ),
  },
];

export default function EliminarCuenta() {
  return (
    <LegalPage
      actual="Eliminar mi cuenta"
      titulo="Eliminar mi cuenta de Vyro"
      intro={<p>Puedes eliminar tu cuenta de Vyro cuando quieras. Esta página explica cómo, qué se borra y qué se conserva.</p>}
      secciones={secciones}
    />
  );
}
