function convertTime(duration) {
  const numericDuration = Number(duration);
  const MAX_TRACK_DURATION_MS = 24 * 60 * 60 * 1000;

  if (!Number.isFinite(numericDuration) || numericDuration <= 0 || numericDuration > MAX_TRACK_DURATION_MS) {
    return "--:--";
  }

  const totalSeconds = Math.floor(numericDuration / 1000);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600) % 24;

  const formattedMinutes = minutes < 10 ? "0" + minutes : String(minutes);
  const formattedSeconds = seconds < 10 ? "0" + seconds : String(seconds);

  if (numericDuration < 3600000) {
    return `${formattedMinutes}:${formattedSeconds}`;
  }

  const formattedHours = hours < 10 ? "0" + hours : String(hours);
  return `${formattedHours}:${formattedMinutes}:${formattedSeconds}`;
}

function convertNumber(number, decPlaces = 0) {
  const numericValue = Number(number);
  if (!Number.isFinite(numericValue) || numericValue < 0) return 0;
  if (numericValue < 1000) return numericValue;

  const places = Math.max(0, Math.min(6, Math.trunc(Number(decPlaces) || 0)));
  const factor = Math.pow(10, places);
  const abbrev = ["K", "M", "B", "T"];

  for (let i = abbrev.length - 1; i >= 0; i--) {
    const size = Math.pow(10, (i + 1) * 3);
    if (size <= numericValue) {
      let scaled = Math.round((numericValue * factor) / size) / factor;
      let suffixIndex = i;
      if (scaled === 1000 && suffixIndex < abbrev.length - 1) {
        scaled = 1;
        suffixIndex++;
      }
      return `${scaled}${abbrev[suffixIndex]}`;
    }
  }

  return numericValue;
}

module.exports = {
  convertTime,
  convertNumber,

  chunk: function (arr, size) {
    const temp = [];
    for (let i = 0; i < arr.length; i += size) {
      temp.push(arr.slice(i, i + size));
    }
    return temp;
  },

  convertHmsToMs: function (hms) {
    const a = String(hms || "").split(":");

    if (a.length < 2) {
      return +a[0] * 1000;
    } else if (a.length < 3) {
      return (+a[0] * 60 + +a[1]) * 1000;
    } else {
      return (+a[0] * 60 * 60 + +a[1] * 60 + +a[2]) * 1000;
    }
  },
};
