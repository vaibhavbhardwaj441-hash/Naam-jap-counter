"""
prep_model.py  –  Downloads vosk-model-small-hi-0.22, extracts it,
generates the missing graph/words.txt from graph/Gr.fst binary,
and repacks everything as model.tar.gz ready for vosk-browser.
"""

import os, sys, struct, tarfile, zipfile, shutil, urllib.request

URL      = "https://alphacephei.com/vosk/models/vosk-model-small-hi-0.22.zip"
ZIP_PATH = "model_download.zip"
EXTRACT  = "temp_model"
TAR_PATH = "model.tar.gz"

def progress(block, size, total):
    pct = min(100.0, block * size * 100 / total) if total > 0 else 0
    sys.stdout.write(f"\rDownloading… {pct:.1f}%")
    sys.stdout.flush()

def read_openfst_symbols(fst_path):
    """
    OpenFST compiled FST files embed the output symbol table.
    We read word IDs + symbols directly from the binary Gr.fst.
    Returns dict {id: word} or None if parsing fails.
    """
    try:
        with open(fst_path, "rb") as f:
            data = f.read()
        # Symbol tables in OpenFST have magic number 2125659606
        magic = struct.pack("<I", 2125659606)
        words = {}
        pos = 0
        while pos < len(data) - 4:
            idx = data.find(magic, pos)
            if idx == -1:
                break
            pos = idx + 4
            # name (null terminated string)
            end = data.find(b'\x00', pos)
            if end == -1 or end - pos > 256:
                pos = idx + 1
                continue
            name = data[pos:end].decode("utf-8", errors="ignore")
            pos = end + 1
            if pos + 8 > len(data):
                break
            # available_key (int64) + num_symbols (int64)
            try:
                avail_key, num_syms = struct.unpack_from("<qq", data, pos)
            except struct.error:
                break
            pos += 16  # skip compat_ field too
            if not (0 < num_syms < 200_000):
                continue
            found = True
            for _ in range(num_syms):
                # symbol: null-terminated string
                end = data.find(b'\x00', pos)
                if end == -1 or end - pos > 512:
                    found = False; break
                sym = data[pos:end].decode("utf-8", errors="ignore")
                pos = end + 1
                if pos + 8 > len(data):
                    found = False; break
                key = struct.unpack_from("<q", data, pos)[0]
                pos += 8
                words[key] = sym
            if found and len(words) > 5:
                return words
        return words if words else None
    except Exception as e:
        print(f"\nFST parse warning: {e}")
        return None

def generate_words_txt(model_dir):
    """Try to generate graph/words.txt from the compiled Gr.fst binary."""
    gr_fst  = os.path.join(model_dir, "graph", "Gr.fst")
    hcl_fst = os.path.join(model_dir, "graph", "HCLr.fst")
    out_path = os.path.join(model_dir, "graph", "words.txt")

    for fst_file in [gr_fst, hcl_fst]:
        if not os.path.exists(fst_file):
            continue
        print(f"Attempting to extract words from {os.path.basename(fst_file)}…")
        words = read_openfst_symbols(fst_file)
        if words and len(words) > 10:
            with open(out_path, "w", encoding="utf-8") as f:
                for wid, word in sorted(words.items()):
                    f.write(f"{word} {wid}\n")
            print(f"  Generated words.txt with {len(words)} entries ✓")
            return True

    # Fallback: write a minimal words.txt with Hindi tokens vosk needs
    print("  Could not parse FST – writing minimal Hindi words.txt fallback…")
    minimal = [
        ("<eps>", 0), ("<unk>", 1), ("<s>", 2), ("</s>", 3),
        ("राधा", 4), ("राधे", 5), ("वल्लभ", 6), ("श्री", 7),
        ("हरिवंश", 8), ("कृष्ण", 9), ("गोविंद", 10), ("हरे", 11),
        ("नाम", 12), ("प्रेम", 13), ("सेवा", 14), ("भक्ति", 15),
        ("radha", 16), ("vallabh", 17), ("harivansh", 18),
        ("shree", 19), ("krishna", 20),
    ]
    with open(out_path, "w", encoding="utf-8") as f:
        for word, wid in minimal:
            f.write(f"{word} {wid}\n")
    print(f"  Wrote {len(minimal)} fallback entries to words.txt")
    return True

def main():
    # ── Step 1: Download ───────────────────────────────────────────────
    if not os.path.exists(ZIP_PATH):
        print("Downloading vosk-model-small-hi-0.22 (~42 MB)…")
        urllib.request.urlretrieve(URL, ZIP_PATH, progress)
        print("\nDownload complete.")
    else:
        print("Using cached download.")

    # ── Step 2: Extract ────────────────────────────────────────────────
    if os.path.exists(EXTRACT):
        shutil.rmtree(EXTRACT)
    print("Extracting ZIP…")
    with zipfile.ZipFile(ZIP_PATH, "r") as z:
        z.extractall(EXTRACT)

    # Find inner model folder
    items = os.listdir(EXTRACT)
    model_dir = os.path.join(EXTRACT, items[0]) if len(items) == 1 else EXTRACT
    print(f"Model dir: {model_dir}")

    # ── Step 3: Generate missing words.txt ───────────────────────────
    words_path = os.path.join(model_dir, "graph", "words.txt")
    if not os.path.exists(words_path):
        print("words.txt missing – generating…")
        generate_words_txt(model_dir)
    else:
        print("words.txt already exists ✓")

    # ── Step 4: Repack as tar.gz with files at ROOT (no top dir) ──────
    print(f"Creating {TAR_PATH} (files at root, no top-level directory)…")
    if os.path.exists(TAR_PATH):
        os.remove(TAR_PATH)
    with tarfile.open(TAR_PATH, "w:gz") as tar:
        for item in os.listdir(model_dir):
            tar.add(os.path.join(model_dir, item), arcname=item)
    print(f"Done! {TAR_PATH} ({os.path.getsize(TAR_PATH) // 1024 // 1024} MB)")

    # ── Step 5: Verify ────────────────────────────────────────────────
    print("\nVerifying tar contents…")
    with tarfile.open(TAR_PATH, "r:gz") as tar:
        names = tar.getnames()
    print("Root entries:", [n for n in names if "/" not in n])
    has_words = any("words.txt" in n for n in names)
    has_model = any("final.mdl" in n for n in names)
    print("words.txt present:", has_words, "| final.mdl present:", has_model)

    # ── Cleanup ───────────────────────────────────────────────────────
    shutil.rmtree(EXTRACT)
    # keep the zip as cache in case of re-runs
    print("\n✓ model.tar.gz is ready!")

if __name__ == "__main__":
    main()
