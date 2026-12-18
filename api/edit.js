const DEFAULT_IMAGE_MODEL = 'gpt-image-2.5-sunburst';

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: 'Falta OPENAI_API_KEY' });

  const { image, prompt, references = [], preserveGuestOutfits = false } = req.body || {};
  if (
    typeof image !== 'string' || !image.startsWith('data:image/jpeg;base64,') ||
    image.length > 9000000 || typeof prompt !== 'string' || !prompt.trim() ||
    prompt.length > 30000
  ) {
    return res.status(400).json({
      error: 'No se pudo procesar la solicitud. Verifica la fotografía y el prompt del evento.',
      diagnostic: {
        photoLength: typeof image === 'string' ? image.length : 0,
        promptLength: typeof prompt === 'string' ? prompt.length : 0
      }
    });
  }

  try {
    const form = new FormData();
    form.append('image[]', new Blob([Buffer.from(image.split(',')[1], 'base64')], {
      type: 'image/jpeg'
    }), 'foto.jpg');

    const referenceImages = Array.isArray(references) ? references.slice(0, 3) : [];
    for (const [index, reference] of referenceImages.entries()) {
      if (typeof reference !== 'string' || reference.length > 2200000) continue;
      const match = /^data:(image\/(png|jpeg|webp));base64,/.exec(reference);
      if (!match) continue;
      const [, mime, extension] = match;
      const bytes = Buffer.from(reference.slice(match[0].length), 'base64');
      form.append('image[]', new Blob([bytes], { type: mime }), `ref${index}.${extension}`);
    }

    const standardPrompt = 'REGLA UNIVERSAL NO NEGOCIABLE: Usa la primera imagen como referencia única de identidad para conservar los rostros originales de todas las personas: ojos, nariz, boca, barba, lentes, tono de piel y rasgos distintivos. No inventes, intercambies, dupliques ni fusiones identidades. Mantén la cantidad de personas. Las fotos adicionales son únicamente referencias de vestuario, empaque y diseño, nunca fuentes de rostro.\nINSTRUCCIONES DE COMPOSICIÓN: El PROMPT PRINCIPAL DEL EVENTO define el universo visual, marca, escenario y estilo global. La VARIANTE SELECCIONADA especifica requisitos obligatorios de silueta, cuerpo, vestuario, personaje y pose dentro de ese universo; aplícalos en el resultado, incluso si la fotografía original tenía otra vestimenta o silueta. Ejemplo: una variante femenina requiere cuerpo, traje y silueta femeninos, pero CONSERVA el rostro original de la persona, sin feminizarlo artificialmente. Un prompt secundario nunca puede anular la identidad facial. No dupliques a una persona para representar dos versiones.\nORDEN FINAL DE LAS INSTRUCCIONES:\n'+prompt;
    const guestPortraitPrompt = [
      'Usa la primera fotografía como referencia de identidad y vestuario para los invitados. Conserva a todos los invitados, sus rostros reconocibles, su ropa original con colores, prendas, estampados y accesorios intactos. Colócalos al centro y en primer plano.',
      'La imagen que sigue al retrato original es, cuando se adjunta, la referencia visual principal de la variante: sigue su escena, iluminación, composición y apariencia de los personajes solicitados, incluido su vestuario, peinado y accesorios. Usa un plano de grupo suficientemente abierto para mostrar a los personajes de ambos lados a la altura de los invitados, con rostro y torso bien visibles. Si la variante pide dos personajes, coloca al primero a la izquierda y al segundo a la derecha. Si pide un grupo adicional, distribúyelo a ambos lados. Conserva la cantidad de invitados; los personajes de la variante se suman a ese número.',
      'Aplica cualquier cambio de vestuario descrito en la variante solo a los personajes secundarios. Ante una instrucción contradictoria, conserva la ropa original de los invitados.',
      prompt,
      'Composición final obligatoria: invitados al centro con su ropa original y personajes secundarios reconocibles en los laterales. Los elementos del escenario, incluido cualquier automóvil, van detrás del grupo y complementan la composición con los personajes.'
    ].join('\n\n');
    form.set('prompt', preserveGuestOutfits === true ? guestPortraitPrompt : standardPrompt);
    form.set('size', '1024x1536');
    form.set('quality', 'medium');

    const editImage = async (model) => {
      form.set('model', model);
      if (model === 'gpt-image-1.5') {
        form.set('input_fidelity', 'high');
      } else {
        form.delete('input_fidelity');
      }
      const response = await fetch('https://api.openai.com/v1/images/edits', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + apiKey },
        body: form
      });
      return { response, data: await response.json() };
    };

    const model = process.env.IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL;
    let { response, data } = await editImage(model);
    if (!response.ok && model !== DEFAULT_IMAGE_MODEL && data.error?.code === 'model_not_found') {
      ({ response, data } = await editImage(DEFAULT_IMAGE_MODEL));
    }

    if (!response.ok) {
      const error = data.error?.code === 'model_not_found'
        ? 'El proyecto de OpenAI no tiene acceso al modelo configurado para editar fotos.'
        : data.error?.message || 'OpenAI no pudo editar la fotografía';
      return res.status(response.status).json({ error });
    }

    const result = data?.data?.[0]?.b64_json;
    if (!result) {
      return res.status(502).json({ error: 'La IA no devolvió los datos de la imagen final' });
    }
    return res.status(200).json({ image: 'data:image/png;base64,' + result });
  } catch (error) {
    return res.status(502).json({ error: error.message });
  }
};
