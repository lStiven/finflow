import { describe, expect, it } from "vitest";
import { qrCode } from "@/lib/qr";

/** Each row as a number in base 16, which is how the long ones are kept here. */
const packed = (text: string) =>
  qrCode(text)?.map((row) => BigInt(`0b${row.map(Number).join("")}`).toString(16));

// Every expected drawing comes from another encoder (python `qrcode`, level L,
// mask 0), and was read back with a third program.
describe("qrCode", () => {
  it("draws a short text as the standard does", () => {
    const drawn = qrCode("t.me/finflow")?.map((row) =>
      row.map((dark) => (dark ? "#" : ".")).join(""),
    );
    expect(drawn).toEqual([
      "#######...#.#.#######",
      "#.....#.....#.#.....#",
      "#.###.#.#.#...#.###.#",
      "#.###.#.....#.#.###.#",
      "#.###.#..#.##.#.###.#",
      "#.....#..###..#.....#",
      "#######.#.#.#.#######",
      "........#.#..........",
      "###.#####.#.###...#..",
      ".####..#.###..###.###",
      "..#.###....#...##...#",
      "##..##.....##......#.",
      ".#.####..#.#.......##",
      "........##.#...##.#.#",
      "#######.###.#..######",
      "#.....#.##..#..##..#.",
      "#.###.#.#####..##..#.",
      "#.###.#..##.#.###..#.",
      "#.###.#.##.##.#####.#",
      "#.....#.##..#...##.#.",
      "#######.#..#...#...##",
    ]);
  });

  it("draws a link to the bot", () => {
    const link = `https://t.me/finflow_v2_dev_bot?start=${"A".repeat(43)}`;
    // biome-ignore format: one drawing, read as a block
    expect(packed(link)).toEqual([
      "1fc444427f", "10488bb341", "175221125d", "17499ee55d", "174994435d",
      "10477bbe41", "1fd555557f", "122eeb00", "1df11118c4", "813bbb9cd",
      "1ed7744491", "919deed59", "16c2611bc1", "4226bbd45", "6e4844dcb",
      "f9a2ee84a", "18f11119c1", "90bbbbd05", "55b74408b", "1185dee952",
      "772711ecb", "a3e6bb741", "1b508441f7", "a8a2eedfa", "a69111043",
      "ab3bbb945", "16ff444443", "80deeefc2", "13465111f0", "167bbb17",
      "1fd884475f", "105e2eed10", "17511111f1", "1747bbba30", "175b4447ff",
      "1055eeef5a", "1fd65113a3",
    ]);
  });

  it("draws the longest link there can be, whose data goes in two blocks", () => {
    // A 32-character bot and a 64-character token: what Telegram allows.
    const link = `https://t.me/${"b".repeat(32)}?start=${"-_9Z".repeat(16)}`;
    // biome-ignore format: one drawing, read as a block
    expect(packed(link)).toEqual([
      "1fc43eeee7f", "1049b262641", "1755243735d", "174e8b3335d", "1742840405d",
      "10478b33341", "1fd5555557f", "1adebab00", "1dfd2abbbc4", "182f75111c1",
      "17fd8851585", "b1230ccc51", "12c2201017a", "101e28ccc4d", "3ccccdcdbf",
      "14a6a989812", "1bd8dabbbcf", "19948d111e8", "3cc54d9d17", "1ab9cd8c800",
      "13c376cccca", "11bb7fbfb2d", "1de730cccc3", "1c31dbaba3a", "c4a2ebbb60",
      "89774111cb", "1d608915129", "91f20cccdb", "27a2101078", "e3a20cccc7",
      "126881cdcbf", "d1aec98972", "14ddcfbbbff", "10c91131c", "1fdd459db53",
      "1054dcc8d18", "175f74ccdf0", "174777fbf35", "175f70ccd1b", "1051deba85a",
      "1fd623bbbeb",
    ]);
  });

  it("answers nothing for what does not fit, counted in bytes", () => {
    expect(qrCode("a".repeat(134))).toHaveLength(41);
    expect(qrCode("a".repeat(135))).toBeNull();
    expect(qrCode("ñ".repeat(68))).toBeNull();
  });
});
