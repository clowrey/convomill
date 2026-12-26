// usual.js - what a small shop would say, for whatever nobody has said here yet: so that everything gives a result at the first press. This is the one place for such
// numbers and words. Each has its value and a remark: where it comes from. The page shows them in grey, and what somebody types takes their place and stays.
// Nothing that moves a machine or stands for a measurement is in it: no zero, no tool length, no limit.
// Between "TABLE =" and the last line it is plain JSON: the service reads this same file (usual.py). No page here.
const TABLE = {
  "paper": {
    "shop": ["Test shop", "made up: what is finished with it is marked as a sample, and gets no number of the real row"],
    "customer": ["Sample customer", "made up, and marked the same way"],
    "days_quote": [30, "how long most shops hold a price; metal prices move"],
    "days_invoice": [30, "net 30, the most common term between firms"],
    "terms": ["Payment within {days} days of the invoice.", "the days are those that an invoice has"],
    "terms_at_once": ["Payment when the invoice arrives.", "for a shop whose invoices have no days"],
    "pay": ["By bank transfer or check. Please name the number of this invoice.", "says no account: that is the shop's to say"],
    "tax_name": ["Tax", "what it is called differs from place to place"],
    "tax_rate": [0, "many places take none on work for other firms: whoever has to put one on says how much. As long as nobody has said it there is no line for it"],
    "part": ["Part", "a part without a name; its number in the row is put behind it"],
    "by_hand": [60, "minutes: a part without a program costs an hour of the shop until its price is typed, the least that many shops take for a job"]
  },
  "price": {
    "hour": [90, "dollars for an hour of a mill and the person at it in a small job shop; most ask 60 to 125"],
    "setup": [20, "minutes to set up a side: vise, stop, zero, tools"],
    "next": [2, "minutes to open the vise, clean it and clamp the next piece"],
    "percent": [10, "on top, for scrap and the office"],
    "other": [10, "dollars a pound for a metal that is not in the list of materials: between stainless and the dear ones"],
    "dense": [7.85, "g/cm3, steel: what a metal that is not in the list is taken to weigh"],
    "worth": [{"kr": 10, "sek": 10, "nok": 10, "dkk": 7, "¥": 150, "jpy": 150, "cny": 7, "rmb": 7, "₹": 85, "inr": 85, "zł": 4, "pln": 4, "r$": 5.5, "brl": 5.5, "mxn": 18, "kč": 22, "czk": 22, "ft": 360, "huf": 360, "₩": 1400, "krw": 1400, "r": 18, "zar": 18, "₺": 40, "try": 40, "฿": 33, "thb": 33},
      "how many of that money make a dollar, roughly, so that the usual numbers fit it. Any other sign counts as worth about a dollar, as the euro, the pound and the franc are"]
  },
  "drawing": {
    "rev": ["A", "the first one"],
    "finish": ["As machined", "nothing is done to it after the mill"],
    "drawn": ["Shop", "until somebody puts in a name"]
  },
  "shelf": {
    "bar": [[12, 4, 1], "inches: a foot of flat bar"],
    "plate": [[24, 12, 0.5], "inches: a cut plate as metal dealers sell it"],
    "off": [[6, 4, 0.75], "inches: what is left of a bar"],
    "bar_mm": [[300, 100, 25], "millimetres: the same, in metric sizes"],
    "plate_mm": [[600, 300, 12], "millimetres"],
    "off_mm": [[150, 100, 20], "millimetres"],
    "stock": [[["bar", "aluminum", [36, 2, 0.5]], ["bar", "aluminum", [36, 3, 1]], ["bar", "aluminum", [36, 4, 1]], ["bar", "aluminum", [24, 6, 1]], ["plate", "aluminum", [24, 12, 0.25]], ["plate", "aluminum", [24, 12, 0.5]], ["bar", "steel", [36, 2, 0.5]], ["bar", "steel", [36, 3, 0.5]], ["bar", "steel", [24, 4, 1]], ["bar", "plastic", [24, 4, 1]]],
      "inches: the bars and plates that most small shops keep. Put on the shelf only when somebody presses for it"],
    "stock_mm": [[["bar", "aluminum", [1000, 50, 15]], ["bar", "aluminum", [1000, 80, 25]], ["bar", "aluminum", [1000, 100, 25]], ["bar", "aluminum", [500, 150, 25]], ["plate", "aluminum", [600, 300, 6]], ["plate", "aluminum", [600, 300, 12]], ["bar", "steel", [1000, 50, 12]], ["bar", "steel", [1000, 80, 12]], ["bar", "steel", [500, 100, 25]], ["bar", "plastic", [500, 100, 25]]],
      "millimetres: the same in metric sizes"]
  },
  "table": {
    "slots": [3.75, "inches from the middle of one T-slot to the next: five of them, which run from left to right along the whole of a 48 x 20 table, as on many mills with 40 x 20 of travel"]
  },
  "flat": {
    "inch": ["1/4", "how thick a plate is whose drawing does not say it: the most usual for brackets and covers"],
    "mm": ["6", "the same, in millimetres"],
    "deep_inch": ["1/8", "how deep a pocket is whose drawing does not say it: half of that plate"],
    "deep_mm": ["3", "the same, in millimetres"]
  }
};
/** the usual value, of what: usual('paper', 'shop') */
export const usual = (of, what) => TABLE[of][what][0];
