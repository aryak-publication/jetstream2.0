import re

def normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()

if __name__ == "__main__":
    print(normalize("Jetstream text indexing utility"))
