// schema.js
const schema = {
  // Instrucción global para orientar al modelo sobre el tipo de documento
  _globalInstruction: "Estás analizando imágenes de un Boletín Oficial del Gobierno. Tu objetivo es extraer los datos de identificación del boletín y LISTAR UNA POR UNA todas las normativas (decretos, resoluciones, leyes, etc.) que aparecen en el texto visible.",

  // 1. Datos Generales del Boletín (Cabecera)
  datosDelBoletin: {
    _description: "Información general que suele aparecer en la primera página o en el encabezado de cada página.",
    numeroBoletin: "String. El número oficial del boletín.",
    fechaPublicacion: "String (formato DD/MM/AAAA). La fecha en que se publicó el boletín.",
    anioOTomo: "String. Año de gestión o número de tomo si figura.",
    jurisdiccion: "String. Provincia o entidad gubernamental a la que pertenece (Ej: 'Provincia de Tierra del Fuego')."
  },

  // 2. Listado de Normas (El contenido principal)
  normativas: {
    _description: "Lista secuencial de todas las normas legales (Decretos, Resoluciones, Leyes, Edictos, Licitaciones) que aparecen en las imágenes. Crea un objeto nuevo por cada norma individual detectada.",
    _array: true, // Indica que esto es una lista de elementos
    
    tipoNorma: "String. Clasifica la norma. Ej: 'Decreto', 'Resolución', 'Ley', 'Disposición', 'Edicto', 'Licitación', 'Ordenanza'.",
    numeroNorma: "String. El número identificatorio de la norma (Ej: '1234/23' o '550').",
    anioNorma: "String. El año de la norma si figura separado.",
    
    organismoEmisor: "String. El ministerio, secretaría o ente que emite la norma (Ej: 'Ministerio de Educación', 'Poder Ejecutivo').",
    
    fechaNorma: "String (formato DD/MM/AAAA). La fecha específica en que se firmó esa norma (puede ser distinta a la del boletín).",
    
    temaOAsunto: "String. Título breve o asunto principal. (Ej: 'Designación de personal', 'Aprobación de Licitación Pública').",
    
    sintesisDelContenido: "String. Un resumen de 1 o 2 oraciones explicando QUÉ establece, aprueba o decreta la norma. Sé conciso.",
    
    entidadesOPersonasInvolucradas: "String. Nombres de personas (designadas/removidas) o empresas (adjudicatarias) mencionadas en la parte resolutiva. Si son varias, separarlas por comas."
  }
};

module.exports = schema;