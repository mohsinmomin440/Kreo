const emojis = require("../emojis");

module.exports = {
  progressbar: function (player) {
    const size = 15;
    const line = "▬";
    const slider = emojis.dot || "•";

    if (!player?.queue?.current) return `[ ${slider}${line.repeat(size - 1)} ]`;

    const total = Number(player.queue.current.length) || 0;
    const position = Math.max(0, Number(player.shoukaku?.position ?? player.position ?? 0) || 0);
    const ratio = total > 0 ? Math.min(1, Math.max(0, position / total)) : 0;
    const sliderIndex = Math.min(size - 1, Math.max(0, Math.round((size - 1) * ratio)));

    return line.repeat(sliderIndex) + slider + line.repeat(size - 1 - sliderIndex);
  },
};
