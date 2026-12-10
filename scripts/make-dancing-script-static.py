#!/usr/bin/env python3
"""Make src/assets/fonts/DancingScript-Regular.ttf from Google's variable font.

Dancing Script is published only as a variable font (weight 400 to 700). The
PDFs embed whole static fonts, so the typed-signature font is cut from the
variable one at weight 400:

    python3 scripts/make-dancing-script-static.py "DancingScript[wght].ttf"

Fonts to download: https://github.com/google/fonts/tree/main/ofl/dancingscript

Dancing Script is licensed under the SIL Open Font License 1.1 with the
Reserved Font Name "Dancing Script". Making a static instance is a
modification, and a modified version may not use the reserved name. So the
copy's family and PostScript names are changed (to "SignuDoc Flowing Script")
and the typographic and variable-font names that carried the old one are
removed. The copyright, licence text and licence URL (name IDs 0, 13 and 14)
are kept as they were, and so is the trademark notice (ID 7). The licence itself is in
src/assets/fonts/LICENSE-DancingScript-OFL.txt.

Needs fontTools (pip install fonttools).
"""

import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

OUTPUT = Path("src/assets/fonts/DancingScript-Regular.ttf")
FAMILY = "SignuDoc Flowing Script"
POSTSCRIPT = "SignuDocFlowingScript-Regular"
# Names that carry the family: replaced (1, 3, 4, 6) or dropped (the rest).
DROPPED = {16, 17, 21, 22, 25}


def rename(font):
    names = font["name"]
    version = names.getDebugName(5) or "Version 2.001"
    names.names = [
        record for record in names.names if record.nameID not in DROPPED
    ]
    # Axis and instance names of the variable font, 256 and up.
    names.names = [record for record in names.names if record.nameID < 256]

    for record in names.names:
        if record.nameID == 1:
            record.string = FAMILY
        elif record.nameID == 3:
            record.string = f"{version};{POSTSCRIPT}"
        elif record.nameID == 4:
            record.string = f"{FAMILY} Regular"
        elif record.nameID == 6:
            record.string = POSTSCRIPT


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)

    font = instancer.instantiateVariableFont(TTFont(sys.argv[1]), {"wght": 400})
    # Its labels were names 256 and up, which are gone.
    if "STAT" in font:
        del font["STAT"]
    rename(font)
    font.save(OUTPUT)
    print(f"{OUTPUT}: {OUTPUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
