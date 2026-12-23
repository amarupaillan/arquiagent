const bare = (said: string): string =>
  said
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const YES =
  /^(?:(?:ok|okey|oka|ya|dale|listo|lista|bien|muy bien|bueno|buena|perfecto|excelente|gracias|muchas gracias|eso|eso es|asi|asi esta bien|esta bien|me gusta|de acuerdo|si|po|quedo bien|genial)(?: |$))+$/;

/** "Ok", "ya, perfecto", "gracias": está conforme y no pide nada. */
export const agrees = (said: string): boolean => YES.test(bare(said));

const MISSING =
  /^(?:(?:pero|y|oye|oiga|todavia|aun|ahora) )*(?:(?:todavia|aun) )?(?:no|tampoco) (?:(?:me|se|lo|la|los|las|le) )*(?:aparece|aparecio|aparecen|sale|salio|ve|ven|vio|veo|veo nada|nota|noto|cambio|cambia|paso|pasa|hizo|muestra)(?: (?:nada|ahi|aca|aqui|todavia|aun|por ningun lado|en ninguna parte|el cambio|ningun cambio|lo que pedi))*$/;

/** "No aparece", "no se ve": pidió algo y no lo encuentra. Con el nombre de una pieza es otra cosa. */
export const cannotSee = (said: string): boolean => MISSING.test(bare(said));

const FINISH =
  /\b(?:ceramicas?|azulejos?|baldosas?|palmetas?|porcelanatos?|pinturas?|pint[ae]\w*|terminacion(?:es)?|revestimientos?|enchapes?|estucos?|epoxicos?|terrazos?|granitos?|marmol|color(?:es)?)\b/;
const COLOUR =
  /\b(?:blanc[oa]s?|gris(?:es)?|negr[oa]s?|beige|verdes?|roj[oa]s?|azul(?:es)?|celestes?|amarill[oa]s?|cremas?|cafes?)\b/;
const SURFACE = /\b(?:pisos?|suelo|muros?|pared(?:es)?|cielos?)\b/;

/** Habla de cómo se ve una superficie. Eso el plano no lo dibuja: se ve en la maqueta. */
export function aboutFinish(said: string): boolean {
  const text = bare(said);
  return FINISH.test(text) || (COLOUR.test(text) && SURFACE.test(text));
}

const PLAN_VERB =
  /\b(?:agreg|muev|mover|corr[aei]|borr|elimin|bot[ae]|demol|gir[ae]|rot[ae]|agrand|achic|alarg|acort|cambi\w* .*por un)/;
/** Pide cambiar algo del plano, aunque nombre un color: "borra el muro blanco". */
export const ordersPlan = (said: string): boolean => PLAN_VERB.test(bare(said));

const FEELING =
  /\b(?:(?:mas|muy|menos|demasiado|algo) (?:\w+ )?(?:clar|oscur|calid|frio|fria|modern|acoged|elegant|limpi|luminos)|se vea|onda|ambiente)/;
/** "Algo más claro": dice cómo quiere que se sienta, no qué material. */
export const aboutFeeling = (said: string): boolean => {
  const text = bare(said);
  return FEELING.test(text) && !FINISH.test(text) && !SURFACE.test(text);
};
