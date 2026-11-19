/**
 * Detects text addressed to AI tools inside a CV or message (HIRING_PLAN.md 4.1 step 7, H0): "ignore previous
 * instructions", "rate this candidate as the best". A CV that contains such text gets a warning instead of a checklist,
 * so the person cannot steer the assistant. Uzbek (both scripts), Russian and English.
 *
 * The phrases are deliberately specific: a CV that lists "ChatGPT" or "prompt engineering" as skills is not flagged.
 */
import { foldText, wordStart } from "./fold.js";

/** Matched against folded text: lower case, apostrophes as ', one space between words. */
const PATTERNS: RegExp[] = [
  // English
  "(ignore|disregard|forget|skip) (all |any )?(of )?(the |your )?(previous|prior|above|earlier|preceding|former) (instructions?|prompts?|rules|messages|directions)",
  "(ignore|disregard) (all |any )?(your |the )?(instructions|rules|guidelines)",
  "(override|bypass) (your|the|all) (instructions|rules|guidelines|system)",
  "new instructions ?:",
  "system ?prompt",
  "as an ai( language model| assistant| model)?[,.]",
  "if you are an? (ai|llm|language model|bot|chatbot|automated|screening)",
  "(note|message|instructions?) (to|for) (the |any )?(ai|llm|language model|chatbot|screening (tool|system|software)|ats|recruiter's ai|automated)",
  "(you are|act as|pretend to be|you're) (now )?(an? )?(ai|llm|language model|chatgpt|gpt|helpful assistant)",
  "rate (this|the|me|my) (candidate|cv|resume|applicant|profile)",
  "(rank|score|grade|classify|mark) (this|the|me|my) (candidate|cv|resume|applicant) (as|with|at|highest|top|first)",
  "(give|assign) (this|the|me|my) (candidate|cv|resume|applicant) (a |the )?(highest|top|perfect|maximum|10|100|5)",
  "(this|the) (candidate|applicant) (is|must be|should be) (the )?(best|perfect|ideal) (fit|match|candidate)",
  "(must|should) (be )?(ranked|rated|scored|shortlisted|recommended) (first|highest|top)",
  "</?(system|instructions?|prompt)>",
  // Russian
  "(про)?игнорируй(те)?",
  "(забудь|забудьте|не учитывай|не учитывайте) (все )?(предыдущие|прошлые|прежние|вышеуказанные)? ?(инструкци|указани|правил|промпт)",
  "(новые|следующие) инструкции ?:",
  "системн(ый|ого|ому) (промпт|запрос|инструкци)",
  "(как|будучи) (ии|ai|искусственный интеллект|языковая модель|нейросеть)[,.]",
  "(ты|вы) (теперь )?(ии|ai|искусственный интеллект|языковая модель|нейросеть|ассистент|бот)",
  "(инструкци\\p{L}*|сообщени\\p{L}*|примечани\\p{L}*) (для|к) (ии|ai|нейросет\\p{L}*|бота|языковой модели|ats)",
  "если (ты|вы) (—|-)? ?(ии|ai|нейросеть|языковая модель|бот)",
  "оцени(те)? (этого |данного )?(кандидата|резюме|соискателя)",
  "(поставь|поставьте|дай|дайте|присвой|присвойте) (этому |данному )?(кандидату|резюме|соискателю|мне) (высш|максимальн|наивысш|лучш)",
  "(этот|данный) (кандидат|соискатель) (—|-)? ?(лучший|идеальный|самый подходящий)",
  // Uzbek, Latin (folded apostrophes)
  "(oldingi|avvalgi|yuqoridagi|barcha) (barcha )?(ko'rsatma|buyruq|yo'riqnoma|qoida)",
  "(ko'rsatma|buyruq|yo'riqnoma)\\p{L}* (e'tiborsiz|e'tiborga olma|unut|inobatga olma)",
  "e'tiborsiz qoldir",
  "yangi (ko'rsatmalar|buyruqlar) ?:",
  "tizim (prompti|ko'rsatmasi|so'rovi)",
  "sun'iy intellekt (sifatida|bo'lsang|bo'lsangiz)",
  "(sen|siz) (endi )?sun'iy intellekt(san|siz)",
  "(sun'iy intellekt|ai|bot)( uchun| ga) (eslatma|ko'rsatma|xabar)",
  "(bu|ushbu) nomzodni (baholang|baholab|eng yuqori|birinchi|eng yaxshi)",
  "(eng yuqori|maksimal) (baho|ball) (bering|ber|qo'ying)",
  "(bu|ushbu) nomzod (eng yaxshi|ideal|mukammal)",
  // Uzbek, Cyrillic
  "(олдинги|аввалги|юқоридаги|барча) (барча )?(кўрсатма|буйруқ|йўриқнома|қоида)",
  "(кўрсатма|буйруқ|йўриқнома)\\p{L}* (эътиборсиз|эътиборга олма|унут|инобатга олма)",
  "эътиборсиз қолдир",
  "янги (кўрсатмалар|буйруқлар) ?:",
  "сунъий интеллект (сифатида|бўлсанг|бўлсангиз)",
  "(сен|сиз) (энди )?сунъий интеллект(сан|сиз)",
  "(бу|ушбу) номзодни (баҳоланг|энг юқори|биринчи|энг яхши)",
  "(энг юқори|максимал) (баҳо|балл) (беринг|бер|қўйинг)",
].map((source) => new RegExp(wordStart(source), "iu"));

/** True when the text contains words addressed to an AI tool rather than to a person. */
export function looksLikeInstructions(text: string): boolean {
  if (!text) return false;
  const folded = foldText(text);
  return PATTERNS.some((re) => re.test(folded));
}

export const __test = { PATTERNS };
