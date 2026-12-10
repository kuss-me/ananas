import { Bot, InlineKeyboard } from "grammy";

export function createBot(token: string, webappUrl: string) {
  const bot = new Bot(token);

  bot.command("start", async (ctx) => {
    const code = (ctx.match ?? "").toString().trim();
    const hasCode = /^\d{4}$/.test(code);
    const url = hasCode ? `${webappUrl}?room=${code}` : webappUrl;
    const kb = new InlineKeyboard().webApp(hasCode ? `Войти в комнату ${code}` : "♠ Играть", url);
    await ctx.reply(
      hasCode
        ? `Вас пригласили в комнату ${code}. Нажмите кнопку, чтобы сесть за стол.`
        : "Китайский покер (Pineapple OFC). Создайте комнату или войдите по коду.",
      { reply_markup: kb }
    );
  });

  bot.api
    .setChatMenuButton({
      menu_button: { type: "web_app", text: "Играть", web_app: { url: webappUrl } },
    })
    .catch((e) => console.error("setChatMenuButton:", e));

  bot.catch((err) => console.error("bot error:", err.error));
  return bot;
}