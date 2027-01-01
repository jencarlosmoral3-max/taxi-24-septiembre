import type { Metadata } from "next";
import Link from "next/link";
import { D, LegalPage, type Seccion } from "@/components/legal";

export const metadata: Metadata = {
  title: "Política de privacidad — Vyro",
  description: "Qué datos personales usa Vyro, para qué, con quién los comparte, cuánto tiempo los guarda y cómo ejercer tus derechos.",
};

const secciones: Seccion[] = [
  {
    id: "quien",
    titulo: "Quién es responsable de tus datos",
    cuerpo: (
      <>
        <p>
          Vyro es una app del Sindicato 24 de Septiembre. El sindicato decide para qué se usan tus datos y responde por ellos.
        </p>
        <ul>
          <li>Razón social: <D k="razonSocial" /></li>
          <li>NIT: <D k="nit" /></li>
          <li>Domicilio: <D k="domicilio" /></li>
          <li>Correo para temas de datos personales: <D k="correo" /></li>
          <li>Teléfono: <D k="telefono" /> · WhatsApp: <D k="whatsapp" /></li>
        </ul>
      </>
    ),
  },
  {
    id: "datos",
    titulo: "Qué datos recogemos y para qué",
    cuerpo: (
      <>
        <h3>De todos</h3>
        <ul>
          <li><strong>Cuenta de Google.</strong> Entras solo con Google. Recibimos lo básico que Google entrega para iniciar sesión (tu nombre y tu correo). Sirve para crear y reconocer tu cuenta.</li>
          <li><strong>Nombre.</strong> El que escribes al registrarte. Lo ve la otra persona de tu viaje.</li>
          <li><strong>Teléfono de contacto.</strong> Lo escribes tú. No lo verificamos por SMS. Sirve para que pasajero y conductor puedan llamarse durante un viaje.</li>
          <li><strong>Código para recibir avisos.</strong> Tu teléfono nos da un código de notificaciones (hasta 5 por cuenta, solo Android). Sirve para avisarte de pedidos, ofertas y alertas.</li>
          <li><strong>Uso de la búsqueda de direcciones.</strong> Contamos cuántas búsquedas haces por ventana de tiempo y por día, para poner un tope. No guardamos lo que buscaste en esos contadores.</li>
        </ul>
        <h3>Si pides viajes (pasajero)</h3>
        <ul>
          <li><strong>Pedido de viaje:</strong> punto de recogida exacto, destino, direcciones en texto, tarifa que ofreces, cantidad de pasajeros y un comentario si lo escribes.</li>
          <li><strong>Ubicación del teléfono.</strong> La app la usa para centrar el mapa y proponer el punto de recogida. Sale de tu teléfono para convertirla en dirección, al confirmar un pedido y al pulsar SOS.</li>
          <li><strong>PIN de abordaje:</strong> un número de 4 dígitos para iniciar el viaje con el conductor correcto.</li>
          <li><strong>Mensajes rápidos:</strong> solo frases fijas (por ejemplo «Estoy en la puerta»). No hay texto libre.</li>
          <li><strong>Calificaciones:</strong> estrellas y un comentario opcional de hasta 280 caracteres.</li>
          <li><strong>Contacto de confianza</strong> (opcional): nombre y teléfono de otra persona. Ver la sección 9.</li>
        </ul>
        <h3>Si eres conductor</h3>
        <ul>
          <li><strong>Solicitud:</strong> nombre, carnet de identidad (CI), número de licencia, número de socio, y datos del vehículo (tipo, placa, marca, modelo, color, año, RUAT). Si eres chofer y no dueño, el nombre del dueño. Las fechas de SOAT e inspección que indicas son una propuesta; el sindicato fija las vigentes.</li>
          <li><strong>Fotos de documentos:</strong> licencia, CI (frente y dorso), RUAT, SOAT, inspección, foto del vehículo y una selfie. Ver la sección 8.</li>
          <li><strong>QR de cobro</strong> (opcional): la imagen del QR de tu banco. Ver la sección 8.</li>
          <li><strong>Forma de cobro declarada:</strong> al terminar el viaje indicas si cobraste en efectivo o con QR. Es solo tu declaración.</li>
          <li><strong>Ubicación mientras estás en línea.</strong> Ver la sección 5.</li>
          <li><strong>Ofertas</strong> que haces a los pedidos.</li>
        </ul>
        <h3>Lo que no hacemos</h3>
        <ul>
          <li>No mostramos publicidad ni usamos herramientas de análisis de terceros dentro de la app.</li>
          <li>No leemos tus contactos, tu micrófono ni tus fotos, salvo las que eliges como documento.</li>
          <li>No vendemos tus datos.</li>
        </ul>
      </>
    ),
  },
  {
    id: "quien-ve",
    titulo: "Quién ve tus datos",
    cuerpo: (
      <>
        <ul>
          <li><strong>La otra persona del viaje.</strong> Cuando hay un conductor asignado y hasta que el viaje termina, ven mutuamente nombre y teléfono. El pasajero ve también la placa, el vehículo, el número de socio y la ubicación del conductor. El conductor ve el punto de recogida y el destino.</li>
          <li><strong>Conductores cercanos.</strong> Al pedir un viaje, los conductores aprobados que están cerca ven el recorrido, el punto de recogida exacto y la tarifa. No ven tu teléfono.</li>
          <li><strong>Quien tenga el enlace de tu viaje.</strong> Ver la sección 6.</li>
          <li><strong>Administradores del sindicato</strong> (panel web). Ven solicitudes de conductores con sus documentos, el padrón, los viajes, las calificaciones con sus comentarios y las alertas SOS. Sus acciones quedan en un registro interno.</li>
          <li><strong>Tu contacto de confianza</strong>, solo si tú le envías un aviso por WhatsApp.</li>
          <li><strong>Calificaciones.</strong> La persona calificada solo ve su promedio y la cantidad de calificaciones. No ve quién la calificó ni el comentario.</li>
        </ul>
      </>
    ),
  },
  {
    id: "proveedores",
    titulo: "Servicios de terceros",
    cuerpo: (
      <>
        <p>Para funcionar usamos estos servicios. Cada uno recibe solo lo que necesita.</p>
        <ul>
          <li>
            <strong>Supabase</strong> (base de datos, inicio de sesión, archivos y funciones del servidor). Guarda todo lo descrito aquí. El proyecto está configurado en la región «sa-east-1» (São Paulo, Brasil).
          </li>
          <li>
            <strong>Google</strong> (inicio de sesión). Google sabe que entras a Vyro. País de procesamiento: <D k="paisGoogle" />.
          </li>
          <li>
            <strong>Firebase Cloud Messaging, de Google</strong> (avisos al teléfono). Recibe el código de tu teléfono y el texto del aviso. El aviso de un pedido al conductor incluye origen, destino y tarifa. País de procesamiento: <D k="paisGoogle" />.
          </li>
          <li>
            <strong>Geoapify</strong> (búsqueda de direcciones y rutas). Las consultas pasan por nuestro servidor, que envía el texto que buscas, o las coordenadas, a Geoapify. No le enviamos tu nombre ni tu cuenta. Según su política, usa centros de datos en la Unión Europea y conserva los datos de cada consulta, incluida la IP del servidor que consulta, hasta 24 horas.
          </li>
          <li>
            <strong>OpenFreeMap</strong> (mapa). Tu teléfono, o tu navegador si abres un enlace de viaje, pide los mosaicos del mapa directamente a este servicio. Por eso recibe tu IP y las zonas del mapa que miras. Según su política, no guarda IP en sus registros de acceso y sus servidores están en Alemania y Finlandia.
          </li>
          <li>
            <strong>GitHub Pages</strong> (aloja esta página, el panel y el enlace de viaje). Recibe la IP de quien abre esas páginas. País de procesamiento: <D k="paisGithub" />.
          </li>
          <li>
            <strong>WhatsApp.</strong> Solo si tú tocas un botón para escribir al sindicato, avisar a tu contacto o compartir tu viaje. Ahí el mensaje lo envías tú y rige la política de WhatsApp.
          </li>
          <li>
            <strong>Google Maps</strong> y <strong>llamadas</strong>: «Navegar» abre la app de mapas de tu teléfono con el destino. Llamar abre el marcador.
          </li>
        </ul>
        <p>
          Estos servicios están fuera de Bolivia. Al usar Vyro aceptas que tus datos pasen por ellos para que la app funcione.
        </p>
      </>
    ),
  },
  {
    id: "ubicacion",
    titulo: "Ubicación, también en segundo plano",
    cuerpo: (
      <>
        <h3>Pasajero</h3>
        <p>Usamos tu ubicación con la app abierta. No hacemos seguimiento continuo del pasajero.</p>
        <h3>Conductor</h3>
        <ul>
          <li>Mientras estás <strong>en línea</strong>, la app envía tu ubicación cada 15 segundos. Durante un viaje, cada 6 segundos.</li>
          <li>Sigue enviando aunque abras otra app o apagues la pantalla. Android lo permite con una notificación fija que dice «Vyro en línea».</li>
          <li>No pedimos el permiso «Permitir todo el tiempo». El servicio empieza con la app abierta y con el permiso «Mientras se usa la app».</li>
          <li>Si te pones fuera de línea o cierras la app deslizándola, deja de enviar.</li>
          <li>Se guarda <strong>una</strong> última posición tuya, que se reemplaza con cada envío. Durante un viaje en curso se guarda además el recorrido, punto por punto.</li>
          <li>Los pasajeros que te esperan ven tu posición. El sindicato la ve en su panel.</li>
        </ul>
        <p>Puedes quitar el permiso de ubicación en los ajustes de Android. Sin él no puedes ser conductor en línea.</p>
      </>
    ),
  },
  {
    id: "enlace",
    titulo: "Viaje en vivo por enlace",
    cuerpo: (
      <>
        <p>El pasajero puede tocar «Compartir viaje» para mandar un enlace por WhatsApp u otra app. Quien lo abra no necesita cuenta ni la app.</p>
        <ul>
          <li><strong>Qué ve:</strong> el estado del viaje, un mapa con la ubicación del taxi, el destino, y del conductor su <strong>nombre de pila, placa, número de socio</strong> y datos del vehículo.</li>
          <li><strong>Qué no ve:</strong> tu teléfono, tu nombre, tu punto de recogida, la tarifa ni tu PIN.</li>
          <li><strong>Hasta cuándo:</strong> el enlace deja de funcionar 12 horas después de crearse, o 2 horas después de que termine el viaje, lo que ocurra primero. También cuando el pasajero toca «Dejar de compartir».</li>
          <li><strong>Quién puede verlo:</strong> cualquier persona que tenga el enlace. Es el pasajero quien decide a quién se lo manda. Si lo reenvían, también lo verán.</li>
          <li>El código del enlace va después del símbolo «#», que no se envía a ningún servidor al abrir la página. En nuestra base solo guardamos una huella del código, no el código.</li>
        </ul>
      </>
    ),
  },
  {
    id: "sos",
    titulo: "Botón SOS",
    cuerpo: (
      <>
        <ul>
          <li>Al pulsar SOS guardamos quién lo pulsó, la hora, el viaje y tu ubicación en ese momento (si el teléfono la tiene).</li>
          <li>Avisamos a los administradores del sindicato con una notificación. El aviso no lleva ubicación ni nombres.</li>
          <li>Un administrador puede ver tu nombre, tu teléfono, el viaje, tu ubicación y, si lo cargaste, el nombre y teléfono de tu contacto de confianza.</li>
          <li>El SOS no llama a la policía. En una emergencia llama al <strong>110</strong>.</li>
          <li>Para avisar a tu contacto de confianza, la app abre WhatsApp con el mensaje escrito. Tú decides si lo envías. El mensaje incluye tu ubicación y los datos del taxi.</li>
        </ul>
      </>
    ),
  },
  {
    id: "documentos",
    titulo: "Fotos de documentos y QR de cobro",
    cuerpo: (
      <>
        <ul>
          <li>Las fotos de documentos van a un archivo privado. Solo las ve el dueño y los administradores del sindicato, para aprobar o rechazar la solicitud. Ningún pasajero las ve.</li>
          <li>El QR de cobro va a otro archivo privado. Lo ven: tú, los administradores, y el pasajero de tu viaje solo mientras el viaje está en curso y hasta 24 horas después de terminar. Sirve para que te pague.</li>
          <li>Cuando cambias tu QR, la app borra el anterior. Si la app se cierra a mitad del cambio, puede quedar un archivo viejo guardado que ningún pasajero puede leer.</li>
          <li><strong>Vyro no procesa ni confirma pagos.</strong> El QR solo muestra tu código bancario al pasajero. El dinero va directo a ti.</li>
        </ul>
      </>
    ),
  },
  {
    id: "contacto-confianza",
    titulo: "Contacto de confianza (datos de otra persona)",
    cuerpo: (
      <>
        <p>
          Si cargas un contacto de confianza, nos das el nombre y el teléfono de <strong>otra persona</strong>. Hazlo solo si esa persona sabe y está de acuerdo.
        </p>
        <ul>
          <li>Se usa solo para el aviso por WhatsApp que tú envías y para que un administrador pueda llamarla si pulsas SOS.</li>
          <li>Esa persona no recibe nada de Vyro por su cuenta. Solo recibe mensajes que tú le mandas.</li>
          <li>Puedes cambiarlo o quitarlo cuando quieras en Perfil. Se borra al eliminar tu cuenta.</li>
          <li>Si eres esa persona y no quieres figurar, escribe a <D k="correo" /> y lo quitamos.</li>
        </ul>
      </>
    ),
  },
  {
    id: "menores",
    titulo: "Menores de edad",
    cuerpo: (
      <>
        <p>
          Vyro no está pensada para menores. Para ser conductor hace falta licencia y documentos de un adulto. La app no verifica la edad de quienes se registran como pasajeros. Edad mínima que fija el sindicato: <D k="edadMinima" />.
        </p>
        <p>Si crees que un menor se registró sin permiso, escribe a <D k="correo" /> y revisamos la cuenta.</p>
      </>
    ),
  },
  {
    id: "conservacion",
    titulo: "Cuánto tiempo guardamos tus datos",
    cuerpo: (
      <>
        <p>Algunos datos se borran solos y otros se conservan:</p>
        <ul>
          <li><strong>Mientras tengas cuenta:</strong> perfil, teléfono, contacto de confianza, documentos, QR y código de avisos.</li>
          <li><strong>Última posición del conductor:</strong> se borra a los 30 días sin ponerse en línea, o al eliminar la cuenta.</li>
          <li><strong>Recorrido de los viajes, punto por punto:</strong> se borra a los 30 días.</li>
          <li><strong>Avisos pendientes:</strong> se borran a las 24 horas.</li>
          <li><strong>Enlaces de viaje:</strong> dejan de funcionar a las 12 horas o 2 horas después del viaje. La huella del código queda guardada.</li>
          <li><strong>Viajes, ofertas, mensajes rápidos, calificaciones y alertas SOS:</strong> se conservan como registro de seguridad del sindicato. Plazo máximo que fije el sindicato: <D k="plazoConservacion" />.</li>
          <li><strong>Registro de acciones de administradores:</strong> se conserva.</li>
          <li><strong>Cuenta eliminada:</strong> ver la página <Link href="/eliminar-cuenta/">Eliminar mi cuenta</Link>. Los viajes, las calificaciones y los SOS se conservan sin tu nombre. Las direcciones de esos viajes siguen en el registro.</li>
        </ul>
      </>
    ),
  },
  {
    id: "seguridad",
    titulo: "Seguridad",
    cuerpo: (
      <>
        <ul>
          <li>Tu teléfono se comunica con nuestros servidores por conexión cifrada (HTTPS).</li>
          <li>La base de datos limita qué ve cada persona: un pasajero no ve datos de otros pasajeros, y los documentos están en archivos privados.</li>
          <li>La sesión se guarda en tu teléfono sin cifrado adicional. Usa bloqueo de pantalla. Si pierdes el teléfono, bloquéalo o bórralo a distancia con el servicio de Google para encontrar dispositivos.</li>
          <li>Ninguna medida es perfecta. Si detectamos una filtración que te afecte, te avisaremos.</li>
        </ul>
      </>
    ),
  },
  {
    id: "derechos",
    titulo: "Tus derechos y cómo ejercerlos",
    cuerpo: (
      <>
        <p>Puedes pedirnos que:</p>
        <ul>
          <li><strong>Veas tus datos:</strong> en la app ves tu perfil, tu teléfono, tu contacto de confianza y tu historial de viajes.</li>
          <li><strong>Corrijas tus datos:</strong> tu nombre, tu teléfono y tu contacto de confianza los cambias en Perfil. Si eres un conductor aprobado, el nombre y el teléfono los cambia el sindicato: escribe a <D k="correo" />.</li>
          <li><strong>Los elimines:</strong> en Perfil, «Eliminar cuenta», o sigue los pasos en <Link href="/eliminar-cuenta/">Eliminar mi cuenta</Link>.</li>
          <li><strong>Te expliquemos o limitemos</strong> cualquier otro uso: escribe a <D k="correo" />.</li>
        </ul>
        <p>Respondemos en <D k="plazoRespuesta" />. Podemos pedirte que confirmes que la cuenta es tuya.</p>
      </>
    ),
  },
  {
    id: "cambios",
    titulo: "Cambios en esta política",
    cuerpo: (
      <p>
        Si cambiamos esta política, publicamos aquí la versión nueva con su fecha. Si el cambio afecta cómo usamos tus datos, te avisamos en la app.
      </p>
    ),
  },
];

export default function Privacidad() {
  return (
    <LegalPage
      actual="Política de privacidad"
      titulo="Política de privacidad"
      intro={
        <p>
          Esta política explica qué datos personales usa Vyro, para qué, con quién los comparte y cómo puedes controlarlos. Vyro conecta pasajeros con taxis y mototaxis del Sindicato 24 de Septiembre.
        </p>
      }
      secciones={secciones}
    />
  );
}
