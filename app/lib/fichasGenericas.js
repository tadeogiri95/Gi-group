// app/lib/fichasGenericas.js — Fichas base de los puestos (Tadeo, 21/12:
// "investigá las mejores prácticas del rubro y completá las fichas de todos
// los puestos de forma genérica, para tener una base sobre la cual adecuar").
// Cada ficha sigue la estructura habitual de una descripción de puesto:
// misión (para qué existe), tareas principales (con cómo se mide), requisitos,
// competencias, seguridad (riesgos y EPP del rubro: ruido de máquinas, polvo
// de madera/MDF, cortes, atrapamiento, cargas, altura, manejo) e inducción.
// Es una BASE: se elige por el nombre del puesto (y si no, por su área y
// nivel), y solo completa lo que está vacío; después cada empresa la adecua.

const sinAcentos = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// ─── Lo común ──────────────────────────────────────────────────────────────

const SEG_MAQUINA = [
  "Protección auditiva siempre que la máquina esté en marcha (tapones o copas)",
  "Anteojos de seguridad con protección lateral",
  "Calzado de seguridad con puntera",
  "Barbijo o semimáscara para polvo (madera, MDF) si la aspiración no alcanza",
  "Ropa ajustada: sin mangas sueltas, anillos, pulseras ni pelo suelto cerca de partes que giran",
  "No usar guantes cerca de sierras, fresas o rodillos en movimiento; sí para mover placas",
  "Máquina parada y desenergizada antes de limpiar, cambiar herramientas o destrabar piezas",
  "Aspiración de viruta encendida y protecciones de la máquina en su lugar",
  "Levantar placas pesadas entre dos o con ayuda mecánica",
];
const SEG_TALLER = [
  "Calzado de seguridad con puntera",
  "Anteojos de seguridad al cortar, perforar o lijar",
  "Protección auditiva cerca de máquinas en marcha",
  "Guantes para mover placas, perfiles y vidrios",
  "Herramientas eléctricas con cable y enchufe sanos",
  "Orden y limpieza del puesto al terminar el turno",
];
const SEG_OFICINA = [
  "Silla y pantalla a la altura correcta; pausas cortas cada hora de pantalla",
  "Conocer las salidas de emergencia y la ubicación de los matafuegos",
  "Al recorrer la planta: calzado cerrado, protección auditiva y caminar por los pasillos marcados",
];
const SEG_SUPERVISA = [
  "Dar el ejemplo usando los EPP en planta y exigirlos a su gente",
  "Parar un trabajo inseguro y avisar a quien corresponda",
  "Registrar y avisar cualquier accidente o casi accidente el mismo día",
  "Controlar que las protecciones y la aspiración de las máquinas funcionen",
];

const IND_PLANTA = [
  "Recorrido por la planta: salidas, matafuegos, botiquín, baños y vestuario",
  "Normas de seguridad y entrega de EPP (con firma)",
  "Cómo fichar y cómo ver \"Qué me toca hoy\" en Gypi",
  "Cómo leer la orden de trabajo y el despiece",
  "Cómo marcar avance de piezas y reportar fallas en Gypi",
  "A quién avisar si falta material o algo sale mal",
];
const IND_OFICINA = [
  "Presentación del equipo y de cómo se organiza la empresa (organigrama)",
  "Recorrido por la planta para conocer el proceso de punta a punta",
  "Usuario de Gypi y las pantallas que usa el puesto",
  "Normas de la empresa: horarios, permisos, uso de datos y confidencialidad",
];
const COMP_OPERARIO = ["Prolijidad y atención al detalle", "Cuidado de la seguridad propia y de los demás", "Trabajo en equipo con las otras etapas", "Responsabilidad con los tiempos"];
const COMP_JEFE = ["Liderazgo y comunicación clara", "Organización y planificación", "Resolución de problemas", "Toma de decisiones con datos", "Enseñar y desarrollar a su gente"];

// ─── Fichas por puesto (la primera que coincide con el nombre) ─────────────

/** @type {{ id: string, nombre: string, claves: RegExp, ficha: Record<string, any> }[]} */
export const FICHAS_BASE = [
  {
    id: "seccionadora", nombre: "Operario de seccionadora", claves: /seccionadora|corte de placa|cortador/,
    ficha: {
      mision: "Cortar las placas a medida según el despiece, con precisión y el mejor aprovechamiento del material.",
      tareas: ["Preparar la máquina y la hoja según el material y el espesor", "Cargar el plan de corte (optimización) o las medidas del despiece", "Cortar placas y verificar medidas, escuadra y astillado", "Etiquetar y ordenar las piezas por OT para la etapa siguiente", "Guardar retazos aprovechables y registrar el consumo de placas", "Limpieza diaria y mantenimiento básico de la máquina", "Se mide por: piezas cortadas por hora, piezas mal cortadas y desperdicio de placa"],
      requisitos: ["Secundario completo o equivalente", "Experiencia de 1 año o más en seccionadora o escuadradora", "Lectura de planos y despieces; uso de cinta y calibre", "Manejo básico de computadora (plan de corte)"],
      competencias: COMP_OPERARIO.concat("Cuidado del material (aprovechamiento)"),
      seguridad: SEG_MAQUINA,
      induccion: ["Uso seguro de la seccionadora: arranque, parada de emergencia y cambio de hoja", "Cómo leer el plan de corte y el etiquetado de piezas", "Tipos de placa, espesores y sentido de la veta", "Dónde van los retazos y cómo se registran"],
    },
  },
  {
    id: "canteadora", nombre: "Canteador/a", claves: /cante|pegadora de canto|enchapad/,
    ficha: {
      mision: "Pegar el canto a las piezas con buena terminación y sin despegues, a tiempo para la etapa siguiente.",
      tareas: ["Preparar la canteadora: temperatura del adhesivo, rollo de canto y ajustes", "Cantear las piezas según la etiqueta (qué lados y qué canto)", "Controlar pegado, rebaje, esquinas y limpieza de cola", "Ordenar las piezas canteadas por OT", "Cambiar rollos y cargar adhesivo; registrar consumo de canto", "Limpieza diaria y mantenimiento básico", "Se mide por: metros de canto por hora y piezas para reprocesar"],
      requisitos: ["Secundario completo o equivalente", "Experiencia en canteadora (deseable)", "Lectura de etiquetas y despieces"],
      competencias: COMP_OPERARIO,
      seguridad: SEG_MAQUINA.concat("Cuidado con el adhesivo caliente: no tocar el crisol ni el rodillo"),
      induccion: ["Uso seguro de la canteadora y temperatura de trabajo", "Tipos de canto y cuál va en cada lado según la etiqueta", "Cómo detectar y corregir un despegue"],
    },
  },
  {
    id: "cnc", nombre: "Operario CNC", claves: /cnc|router|centro de mecanizado|mecanizad|pantograf/,
    ficha: {
      mision: "Mecanizar las piezas (perforaciones, ranuras, fresados) exactas según el programa, sin errores ni roturas.",
      tareas: ["Cargar el programa de la pieza y verificar origen y herramientas", "Fijar la pieza (vacío o prensas) y mecanizar", "Controlar la primera pieza de cada tanda contra el plano", "Cambiar y cuidar fresas y mechas; avisar desgaste", "Ordenar las piezas por OT y marcar avance en Gypi", "Limpieza diaria de la mesa y mantenimiento básico", "Se mide por: piezas por hora, piezas rechazadas y horas de máquina parada"],
      requisitos: ["Secundario completo; técnico deseable", "Experiencia de 1 a 3 años en CNC de madera", "Lectura de planos y nociones de programación CNC"],
      competencias: COMP_OPERARIO.concat("Pensamiento lógico y manejo de computadora"),
      seguridad: SEG_MAQUINA.concat("No entrar al área de trabajo del cabezal con la máquina en marcha"),
      induccion: ["Uso seguro del CNC: parada de emergencia, origen y cambio de herramienta", "Cómo cargar y verificar un programa", "Qué hacer si una pieza se suelta o una fresa se rompe"],
    },
  },
  {
    id: "garlopa", nombre: "Operario de máquinas de madera maciza", claves: /garlopa|cepilladora|regruesad|escuadradora|moldurad|tupi/,
    ficha: {
      mision: "Preparar la madera maciza (planear, escuadrar, regruesar y cortar) a la medida que necesitan las puertas y marcos.",
      tareas: ["Elegir y revisar la madera (nudos, humedad, rajaduras)", "Planear y escuadrar en garlopa; regruesar en cepilladora", "Cortar a largo y ancho en escuadradora", "Controlar medidas, escuadra y terminación", "Ordenar las piezas por OT y marcar avance", "Limpieza y afilado/cambio de cuchillas (máquina parada)", "Se mide por: piezas por hora, piezas fuera de medida y aprovechamiento de la madera"],
      requisitos: ["Experiencia en carpintería de madera maciza", "Lectura de planos y uso de instrumentos de medición"],
      competencias: COMP_OPERARIO.concat("Conocimiento de la madera (veta, humedad, defectos)"),
      seguridad: SEG_MAQUINA.concat("Usar empujadores para piezas cortas: nunca las manos cerca de la cuchilla"),
      induccion: ["Uso seguro de garlopa, cepilladora y escuadradora (protecciones y empujadores)", "Cómo elegir la madera y leer el despiece de puertas"],
    },
  },
  {
    id: "prensa", nombre: "Operario de prensa", claves: /prensa/,
    ficha: {
      mision: "Encolar y prensar las puertas y paneles con buena adherencia, escuadra y sin marcas.",
      tareas: ["Preparar adhesivo y superficies", "Armar el paquete (marco, relleno, chapas) según la OT", "Prensar con la presión y el tiempo correctos", "Controlar escuadra, pegado y terminación al sacar de la prensa", "Registrar consumo de adhesivo y marcar avance", "Se mide por: paneles por turno y paneles para reprocesar"],
      requisitos: ["Experiencia en armado o encolado (deseable)", "Lectura de órdenes de trabajo"],
      competencias: COMP_OPERARIO,
      seguridad: SEG_TALLER.concat("Manos fuera de la zona de cierre de la prensa", "Guantes y anteojos al manipular adhesivos"),
      induccion: ["Uso seguro de la prensa hidráulica y parada de emergencia", "Tipos de adhesivo, tiempos de prensado y secado"],
    },
  },
  {
    id: "armador", nombre: "Armador/a", claves: /armad/,
    ficha: {
      mision: "Armar los muebles y puertas completos, a escuadra y con herrajes que funcionen, listos para embalar o instalar.",
      tareas: ["Juntar todas las piezas y herrajes de la OT antes de empezar", "Armar módulos, cajones y puertas según el plano", "Colocar y regular herrajes (bisagras, correderas, manijas)", "Controlar escuadra, terminación y funcionamiento", "Embalar e identificar los bultos por OT", "Avisar piezas faltantes o con fallas", "Se mide por: módulos por día, devoluciones de obra y horas por OT"],
      requisitos: ["Experiencia en armado de muebles o carpintería", "Lectura de planos", "Manejo de herramientas eléctricas manuales"],
      competencias: COMP_OPERARIO,
      seguridad: SEG_TALLER.concat("Cuidado de la espalda al mover módulos: pedir ayuda con los grandes"),
      induccion: ["Cómo juntar una OT (piezas, herrajes, planos)", "Herrajes de la empresa y cómo se regulan", "Control final y embalaje"],
    },
  },
  {
    id: "instalador", nombre: "Instalador/a", claves: /instalad|colocad|montad/,
    ficha: {
      mision: "Instalar los trabajos en la obra del cliente, bien terminados, en el tiempo previsto y dejando el lugar limpio.",
      tareas: ["Revisar la OT, los planos y que el material esté completo antes de salir", "Descargar, ingresar y proteger el material en obra", "Instalar, nivelar, fijar y regular", "Resolver ajustes en obra y avisar faltantes o diferencias de medida", "Dejar limpio y hacer el control final con el cliente", "Registrar el avance y las fotos en Gypi", "Se mide por: instalaciones sin volver, días previstos vs reales y reclamos del cliente"],
      requisitos: ["Experiencia en instalación de muebles o carpintería", "Lectura de planos", "Manejo de herramientas eléctricas", "Registro de conducir (deseable)"],
      competencias: COMP_OPERARIO.concat("Trato cordial con el cliente", "Autonomía para resolver en obra"),
      seguridad: ["Calzado de seguridad, anteojos y protección auditiva al cortar o perforar", "Casco en obras en construcción", "Escaleras en buen estado; arnés si trabaja a más de 2 metros", "Detectar caños y cables antes de perforar", "Herramientas y alargues en buen estado; no dejar cables en pasillos", "Levantar cargas pesadas entre dos"],
      induccion: ["Cómo preparar la salida a obra (checklist de material y herramientas)", "Trato con el cliente y qué hacer ante un reclamo", "Cómo cargar el avance y las fotos en Gypi"],
    },
  },
  {
    id: "aberturas", nombre: "Operario de aberturas y herrería", claves: /abertura|herreri|alumini|soldad/,
    ficha: {
      mision: "Fabricar e instalar aberturas y trabajos de herrería a medida, con buena terminación y estanqueidad.",
      tareas: ["Cortar perfiles a medida (aluminio o hierro)", "Mecanizar, armar y colocar accesorios y burletes", "Soldar o ensamblar estructuras de herrería", "Colocar vidrios y controlar funcionamiento y estanqueidad", "Instalar en obra, sellar y dejar limpio", "Se mide por: unidades por día, reclamos por filtraciones o ajustes"],
      requisitos: ["Experiencia en aberturas de aluminio o herrería", "Lectura de planos", "Soldadura (para herrería)"],
      competencias: COMP_OPERARIO,
      seguridad: SEG_TALLER.concat("Careta, guantes de cuero y ropa ignífuga al soldar", "Guantes anticorte al manipular vidrios y perfiles"),
      induccion: ["Sistemas de perfiles que usa la empresa", "Uso seguro de ingletadora, soldadora y amoladora"],
    },
  },
  {
    id: "chofer", nombre: "Chofer", claves: /chofer|conductor|reparto|logistic.*operar/,
    ficha: {
      mision: "Llevar materiales y trabajos terminados a destino a tiempo, sin daños y cuidando el vehículo.",
      tareas: ["Revisar el vehículo antes de salir (luces, frenos, cubiertas, documentación)", "Cargar, estibar y asegurar la carga", "Cumplir la hoja de ruta y avisar demoras", "Entregar con remito firmado y registrar el viaje en Gypi", "Retirar materiales de proveedores cuando se lo pidan", "Avisar fallas y vencimientos del vehículo", "Se mide por: entregas a tiempo, daños en el traslado y kilómetros por viaje"],
      requisitos: ["Registro de conducir profesional vigente para el vehículo", "Experiencia en reparto o logística", "Conocimiento de la zona"],
      competencias: ["Responsabilidad y puntualidad", "Cuidado de la carga y del vehículo", "Trato cordial con clientes y proveedores"],
      seguridad: ["Cinturón siempre; nunca usar el celular manejando", "Carga bien atada; no superar el peso permitido", "Calzado de seguridad y guantes al cargar y descargar", "Chaleco reflectivo al bajar en la calle"],
      induccion: ["Vehículos de la empresa y su documentación", "Cómo estibar muebles y placas sin dañarlos", "Cómo registrar viajes y remitos en Gypi"],
    },
  },
  {
    id: "coordinador_produccion", nombre: "Coordinador/a de producción", claves: /coordinad.*(produc|planta|puerta|mueble)|jefe de (planta|taller|produc)|encargad/,
    ficha: {
      mision: "Que la línea a su cargo cumpla el plan del día con calidad, seguridad y el mejor uso de la gente y las máquinas.",
      tareas: ["Repartir el trabajo del día según el plan y las prioridades", "Asegurar que haya material, herramientas y planos antes de empezar", "Seguir el avance en Gypi y destrabar problemas", "Controlar calidad en cada etapa y las piezas para reprocesar", "Cubrir ausencias moviendo gente según la polivalencia", "Enseñar a los nuevos y pedir capacitación", "Se mide por: cumplimiento del plan, reprocesos, horas por OT y accidentes"],
      requisitos: ["Experiencia de 3 años o más en producción de muebles", "Haber coordinado gente (deseable)", "Manejo de Gypi o sistemas similares"],
      competencias: COMP_JEFE.concat("Conocimiento técnico de las máquinas y procesos"),
      seguridad: SEG_SUPERVISA.concat(SEG_MAQUINA.slice(0, 3)),
      induccion: ["Plan de producción, Gantt y balanceo en Gypi", "Matriz de polivalencia de su gente", "Procedimiento ante accidentes y fallas de máquina"],
    },
  },
  {
    id: "supervisor_produccion", nombre: "Supervisor/a de producción", claves: /supervis.*(produc|planta|fabric)|jefe de produc/,
    ficha: {
      mision: "Asegurar que la producción salga en fecha, con calidad y al costo previsto, organizando a coordinadores, gente y máquinas.",
      tareas: ["Armar y confirmar el plan semanal con Comercial y Técnica", "Seguir los indicadores de la planta y corregir desvíos", "Definir prioridades cuando hay atrasos o urgencias", "Planificar mantenimiento, compras de insumos y capacitación", "Revisar costos reales vs presupuestados por OT", "Conducir a coordinadores y evaluar el desempeño", "Se mide por: entregas a tiempo, horas reales vs presupuestadas, desperdicio y accidentes"],
      requisitos: ["Técnico o estudios afines (deseable)", "Experiencia de 5 años o más en producción, con gente a cargo", "Manejo de planillas y sistemas de gestión"],
      competencias: COMP_JEFE.concat("Visión de costos y mejora continua"),
      seguridad: SEG_SUPERVISA,
      induccion: ["Indicadores de la planta y reportes de Gypi", "Proceso completo: de la venta a la instalación", "Presupuestado vs real de las OT"],
    },
  },
  {
    id: "supervisor_instalaciones", nombre: "Supervisor/a de instalaciones", claves: /supervis.*instal|jefe de instal|jefe de obra/,
    ficha: {
      mision: "Que cada instalación salga en fecha, bien terminada y con el cliente conforme, organizando equipos y viajes.",
      tareas: ["Programar las instalaciones con fecha, equipo y vehículo", "Confirmar con el cliente que la obra está lista", "Controlar que salga completo el material de cada OT", "Visitar obras, resolver imprevistos y hacer el cierre con el cliente", "Registrar reclamos y organizar las vueltas a obra", "Se mide por: instalaciones a tiempo, vueltas a obra y reclamos"],
      requisitos: ["Experiencia en instalación y coordinación de obras", "Registro de conducir"],
      competencias: COMP_JEFE.concat("Trato con clientes y manejo de reclamos"),
      seguridad: SEG_SUPERVISA.concat("Controlar trabajo en altura y estado de escaleras y herramientas"),
      induccion: ["Agenda de instalaciones y viajes en Gypi", "Cómo se cierra una obra con el cliente"],
    },
  },
  {
    id: "supervisor_logistica", nombre: "Supervisor/a de logística", claves: /supervis.*logist|jefe de logist|deposit|expedici/,
    ficha: {
      mision: "Que el material llegue a la planta y los trabajos lleguen al cliente a tiempo y sin daños, al menor costo.",
      tareas: ["Armar las hojas de ruta y asignar vehículos y choferes", "Coordinar retiros a proveedores y entregas a clientes", "Controlar stock de depósito y recepción de materiales", "Seguir mantenimiento y documentación de los vehículos", "Se mide por: entregas a tiempo, daños, costo por viaje y diferencias de stock"],
      requisitos: ["Experiencia en logística o depósito", "Manejo de planillas y sistemas"],
      competencias: COMP_JEFE,
      seguridad: SEG_SUPERVISA.concat("Controlar estiba, pesos y estado de los vehículos"),
      induccion: ["Viajes, vehículos y stock en Gypi", "Proveedores habituales y zonas de entrega"],
    },
  },
  {
    id: "supervisor_proyectos", nombre: "Supervisor/a de proyectos", claves: /supervis.*proyect|jefe de proyect|lider de proyect/,
    ficha: {
      mision: "Llevar cada proyecto de su línea de la venta a la entrega: medidas, fabricación, instalación, plazos y costo.",
      tareas: ["Relevar o validar medidas y definir la solución técnica", "Pedir materiales y coordinar fabricación e instalación", "Seguir el avance y avisar desvíos de plazo o costo", "Cerrar la obra con el cliente", "Se mide por: proyectos en fecha, margen real vs presupuestado y reclamos"],
      requisitos: ["Experiencia en el rubro de la línea (aberturas, herrería, muebles)", "Lectura e interpretación de planos"],
      competencias: COMP_JEFE.concat("Trato con clientes"),
      seguridad: SEG_SUPERVISA,
      induccion: ["Cómo se presupuesta y se sigue una OT en Gypi", "Proveedores y sistemas de la línea"],
    },
  },
  {
    id: "comercial", nombre: "Comercial / Ventas", claves: /comercial|venta|vendedor|asesor/,
    ficha: {
      mision: "Convertir consultas en ventas rentables y mantener a los clientes conformes, de la primera visita a la entrega.",
      tareas: ["Atender consultas, visitas al local y a obra", "Entender la necesidad y armar la propuesta con Técnica", "Presupuestar en el Presupuestero y seguir cada presupuesto enviado", "Cerrar la venta: condiciones, seña y fechas", "Pasar la venta a producción con todo definido (OT)", "Mantener informado al cliente y atender reclamos", "Se mide por: ventas del mes, presupuestos cerrados sobre enviados y margen"],
      requisitos: ["Experiencia en ventas, idealmente de muebles o construcción", "Manejo de computadora y planillas", "Lectura básica de planos"],
      competencias: ["Orientación al cliente", "Negociación", "Comunicación clara", "Organización y seguimiento", "Orientación a resultados"],
      seguridad: SEG_OFICINA.concat("En visitas a obra: calzado cerrado y cuidado con andamios y aberturas"),
      induccion: IND_OFICINA.concat("Productos, terminaciones y precios de referencia", "Cómo se usa el Presupuestero y cómo se pasa una venta a OT"),
    },
  },
  {
    id: "tecnica", nombre: "Técnica / Diseño", claves: /tecnic|diseñ|disen|proyectista|dibujant|despiece|relev/,
    ficha: {
      mision: "Que cada OT llegue a la planta bien definida: diseño aprobado, medidas exactas y despiece sin errores.",
      tareas: ["Relevar medidas en obra o validar las del cliente", "Diseñar el proyecto y presentarlo para aprobación", "Hacer el despiece, el listado de herrajes y las necesidades de material", "Cargar las piezas en Gypi y pasar la OT a producción", "Responder dudas de la planta y la instalación", "Se mide por: OT entregadas en fecha a la planta y errores de despiece o medida"],
      requisitos: ["Estudios en diseño, arquitectura o técnico en carpintería (deseable)", "Manejo de software de diseño (SketchUp, CAD)", "Conocimiento de materiales y herrajes"],
      competencias: ["Atención al detalle", "Pensamiento técnico y creatividad", "Organización", "Comunicación con clientes y planta"],
      seguridad: SEG_OFICINA.concat("En obra: calzado cerrado, cuidado con escaleras y aberturas sin protección"),
      induccion: IND_OFICINA.concat("Estándares de diseño y despiece de la empresa", "Cómo se cargan las piezas en Gypi"),
    },
  },
  {
    id: "personal", nombre: "Gestión de personal / RR HH", claves: /personal|recursos humanos|rr ?hh|rrhh|talento/,
    ficha: {
      mision: "Que la empresa tenga la gente que necesita, en regla, capacitada y con un buen clima de trabajo.",
      tareas: ["Búsqueda, selección e inducción de personal", "Legajos, altas, bajas y vencimientos de documentación", "Control de asistencia, horas y novedades para sueldos", "Plan de capacitación y matriz de polivalencia", "Seguimiento del ausentismo y del clima laboral", "Coordinar con Higiene y Seguridad y la ART", "Se mide por: ausentismo, rotación, puestos cubiertos y capacitaciones hechas"],
      requisitos: ["Estudios en RR HH, administración o afines", "Conocimiento de la ley de contrato de trabajo y el convenio aplicable", "Manejo de planillas y sistemas"],
      competencias: ["Confidencialidad", "Escucha y empatía", "Organización", "Criterio para resolver conflictos"],
      seguridad: SEG_OFICINA,
      induccion: IND_OFICINA.concat("Equipo y horarios, permisos y legajos en Gypi", "Convenio colectivo y políticas internas"),
    },
  },
  {
    id: "administracion", nombre: "Administración", claves: /administra|contab|tesor|factur|cobranz|pagos|compras/,
    ficha: {
      mision: "Que los números de la empresa estén al día y en regla: cobros, pagos, compras, impuestos y reportes.",
      tareas: ["Facturar y seguir las cobranzas", "Cargar compras y gastos; programar y hacer pagos", "Conciliar bancos y caja", "Mantener al día impuestos y papeles con el estudio contable", "Preparar los reportes del mes para la gerencia", "Se mide por: cobranza en término, pagos sin atraso y cierre del mes en fecha"],
      requisitos: ["Estudios contables o administrativos", "Manejo de planillas y sistemas de gestión", "Conocimiento de impuestos (IVA, ingresos brutos)"],
      competencias: ["Prolijidad y exactitud", "Confidencialidad", "Organización", "Responsabilidad con los plazos"],
      seguridad: SEG_OFICINA,
      induccion: IND_OFICINA.concat("Finanzas en Gypi: caja, cuentas corrientes y órdenes de pago", "Calendario de vencimientos"),
    },
  },
  {
    id: "gerencia_finanzas", nombre: "Gerencia de finanzas", claves: /gerencia de finanz|gerente de finanz|gerente administ|cfo/,
    ficha: {
      mision: "Cuidar la salud financiera de la empresa: rentabilidad, flujo de fondos, presupuesto e inversiones.",
      tareas: ["Armar el presupuesto anual y seguir real vs presupuesto", "Proyectar el flujo de fondos y la financiación", "Analizar márgenes por línea, cliente y OT", "Definir políticas de precios, cobros y pagos con Comercial", "Controlar la administración y el cumplimiento impositivo", "Informar a los socios", "Se mide por: margen, flujo de caja, cumplimiento del presupuesto y endeudamiento"],
      requisitos: ["Contador/a, licenciado/a en administración o economía", "Experiencia de 5 años o más en finanzas de empresas"],
      competencias: COMP_JEFE.concat("Visión del negocio y análisis financiero"),
      seguridad: SEG_OFICINA,
      induccion: IND_OFICINA.concat("Estado de resultados, flujo y presupuesto en Gypi"),
    },
  },
  {
    id: "gerencia_operaciones", nombre: "Gerencia de operaciones", claves: /gerencia de operac|gerente de operac|gerente general|director de operac/,
    ficha: {
      mision: "Que la empresa venda, fabrique, instale y entregue lo prometido, en fecha, con calidad y rentabilidad.",
      tareas: ["Fijar objetivos y prioridades de las áreas a su cargo", "Seguir los indicadores de ventas, producción, instalación y logística", "Coordinar a los supervisores y resolver conflictos entre áreas", "Aprobar inversiones, compras importantes y cambios de procesos", "Impulsar la mejora continua y la seguridad", "Informar a los socios", "Se mide por: entregas a tiempo, margen, satisfacción de clientes y accidentes"],
      requisitos: ["Estudios en ingeniería, administración o afines (deseable)", "Experiencia de 5 años o más conduciendo áreas de operaciones"],
      competencias: COMP_JEFE.concat("Visión del negocio", "Negociación"),
      seguridad: SEG_SUPERVISA.slice(0, 2).concat(SEG_OFICINA.slice(1)),
      induccion: IND_OFICINA.concat("Tablero del mes y reportes de Gypi"),
    },
  },
  {
    id: "asamblea", nombre: "Asamblea de socios / Dirección", claves: /asamblea|socio|directorio|director|dueñ|duen/,
    ficha: {
      mision: "Fijar el rumbo de la empresa y controlar que la gerencia lo cumpla, cuidando el capital de los socios.",
      tareas: ["Aprobar la estrategia, el presupuesto anual y las inversiones grandes", "Designar y evaluar a la gerencia", "Revisar los resultados y aprobar los balances", "Definir la distribución de utilidades", "Se mide por: rentabilidad, crecimiento y solvencia de la empresa"],
      requisitos: ["Ser socio/a de la empresa según el contrato social"],
      competencias: ["Visión estratégica", "Toma de decisiones", "Ética y transparencia"],
      seguridad: SEG_OFICINA.slice(1),
      induccion: ["Contrato social y reglas de funcionamiento entre socios", "Tablero de indicadores de la empresa"],
    },
  },
];

// ─── Si el nombre no coincide: por nivel ───────────────────────────────────

const POR_NIVEL = {
  operativo: {
    mision: "Hacer las tareas del puesto con calidad, seguridad y a tiempo, según las órdenes de trabajo.",
    tareas: ["Cumplir las tareas del día según la OT y las indicaciones de su responsable", "Controlar la calidad de lo que hace antes de pasarlo", "Marcar el avance en Gypi y avisar problemas", "Mantener ordenado y limpio el puesto", "Se mide por: trabajo hecho en tiempo y sin reprocesos"],
    requisitos: ["Secundario completo o equivalente", "Experiencia en tareas similares (deseable)"],
    competencias: COMP_OPERARIO,
    seguridad: SEG_TALLER,
    induccion: IND_PLANTA,
  },
  mando: {
    mision: "Conducir a su equipo para cumplir los objetivos del área con calidad, seguridad y buen clima.",
    tareas: ["Organizar y repartir el trabajo del equipo", "Seguir los indicadores del área y corregir desvíos", "Resolver problemas y coordinar con otras áreas", "Capacitar y evaluar a su gente", "Se mide por: objetivos del área cumplidos y desempeño del equipo"],
    requisitos: ["Experiencia en el área y en conducción de personas"],
    competencias: COMP_JEFE,
    seguridad: SEG_SUPERVISA,
    induccion: IND_OFICINA,
  },
  gerencia: {
    mision: "Definir objetivos y recursos del área y asegurar que se cumplan con rentabilidad.",
    tareas: ["Fijar objetivos y presupuesto del área", "Seguir indicadores y tomar decisiones", "Conducir a los responsables a su cargo", "Informar a la dirección", "Se mide por: resultados del área contra el presupuesto"],
    requisitos: ["Estudios universitarios afines (deseable)", "Experiencia de 5 años o más en puestos de conducción"],
    competencias: COMP_JEFE.concat("Visión del negocio"),
    seguridad: SEG_OFICINA,
    induccion: IND_OFICINA,
  },
};

/** El tipo de nivel de un puesto: operativo, mando (supervisión/coordinación) o gerencia. */
function tipoNivel(nivel, niveles = []) {
  const n = sinAcentos(nivel?.nombre);
  if (/gerenc|gerente|direc|asamblea|socio/.test(n)) return "gerencia";
  if (/supervis|coordin|jefe|encargad|lider/.test(n)) return "mando";
  if (/operat|ayudant|operari|aprendiz/.test(n)) return "operativo";
  // Por orden: el más bajo es operativo, los dos de arriba gerencia
  const ordenes = niveles.map((x) => Number(x.orden)).filter(Number.isFinite).sort((a, b) => a - b);
  const o = Number(nivel?.orden);
  if (!Number.isFinite(o) || !ordenes.length) return "operativo";
  if (o <= ordenes[0]) return "operativo";
  return o >= ordenes[ordenes.length - 1] - 1 && ordenes.length > 2 ? "gerencia" : "mando";
}

/**
 * La ficha base que le corresponde a un puesto: por su nombre; si no
 * coincide, por su área (Comercial, Técnica, Administración…), y si no, por
 * su nivel. Un nivel de mando o gerencia no toma la ficha de un operario.
 * @returns {{ base: string, ficha: Record<string, any> }}
 */
export function fichaBaseDe(puesto, { areas = [], niveles = [] } = {}) {
  const nivel = niveles.find((n) => n.id === puesto?.nivel_id) || null;
  const area = areas.find((a) => a.id === puesto?.area_id) || null;
  const tipo = tipoNivel(nivel, niveles);
  const esOperativa = (f) => !/^(coordinador_|supervisor_|gerencia_|asamblea|comercial|tecnica|personal|administracion)/.test(f.id);
  const sirve = (f) => tipo === "operativo" ? true : !esOperativa(f);
  const nombre = sinAcentos(puesto?.nombre);
  const porNombre = FICHAS_BASE.find((f) => f.claves.test(nombre) && sirve(f));
  if (porNombre) return { base: porNombre.nombre, ficha: porNombre.ficha };
  const nombreArea = sinAcentos(area?.nombre);
  const porArea = nombreArea ? FICHAS_BASE.find((f) => !esOperativa(f) && f.claves.test(nombreArea) && (tipo !== "operativo" || /comercial|tecnica|administracion|personal/.test(f.id))) : null;
  if (porArea && !/^(supervisor_|coordinador_|gerencia_)/.test(porArea.id)) return { base: porArea.nombre, ficha: porArea.ficha };
  return { base: tipo === "operativo" ? "Operativo (general)" : tipo === "mando" ? "Supervisión / coordinación (general)" : "Gerencia (general)", ficha: POR_NIVEL[tipo] };
}

const CAMPOS = ["mision", "tareas", "requisitos", "competencias", "seguridad", "induccion"];
const vacio = (v) => (Array.isArray(v) ? !v.filter((x) => String(x || "").trim()).length : !String(v ?? "").trim());

/**
 * Lo que la ficha base le completa a un puesto: SOLO los campos vacíos.
 * @returns {{ base: string, campos: Record<string, any> }}
 */
export function completarFicha(puesto, ctx = {}) {
  const { base, ficha } = fichaBaseDe(puesto, ctx);
  const campos = {};
  for (const c of CAMPOS) if (vacio(puesto?.[c]) && ficha[c] && !vacio(ficha[c])) campos[c] = Array.isArray(ficha[c]) ? [...ficha[c]] : ficha[c];
  return { base, campos };
}

/** Los puestos activos a los que la base les completaría algo. */
export function fichasParaCompletar(cat = {}) {
  return (cat.puestos || []).filter((p) => p.activo !== false)
    .map((p) => ({ puesto: p, ...completarFicha(p, cat) }))
    .filter((x) => Object.keys(x.campos).length);
}

export const NOMBRE_CAMPO_FICHA = { mision: "misión", tareas: "tareas", requisitos: "requisitos", competencias: "competencias", seguridad: "seguridad", induccion: "inducción" };
