/** Offer reading only when the browser supplies an on-device English voice. */
export function readAloud(button: HTMLButtonElement, passage: () => string) {
  const synth = window.speechSynthesis;
  const label = button.textContent;
  let current: SpeechSynthesisUtterance | undefined;
  const voice = () =>
    synth
      ?.getVoices()
      .find((v) => v.localService && /^en(?:-|$)/i.test(v.lang));
  const update = () => {
    button.hidden = !voice();
  };
  function stop() {
    if (!current) return;
    current = undefined;
    synth.cancel();
    button.textContent = label;
  }
  function read() {
    if (current) {
      stop();
      return;
    }
    const local = voice(),
      text = passage().trim();
    if (!local || !text) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = local;
    utterance.lang = local.lang;
    current = utterance;
    button.textContent = "Stop reading";
    utterance.onend = utterance.onerror = () => {
      if (current === utterance) {
        current = undefined;
        button.textContent = label;
      }
    };
    synth.speak(utterance);
  }
  update();
  synth?.addEventListener("voiceschanged", update);
  button.addEventListener("click", read);
  window.addEventListener("pagehide", stop);
  return stop;
}
