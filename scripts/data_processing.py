import io
import json
import logging
import os
import re
import sys
import time
import unicodedata
import zipfile

import geopandas as gpd
import pandas as pd
import requests
from sklearn.preprocessing import LabelEncoder

from columns import COLUMNS_IN_USE, RENAMINGS

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
logger = logging.getLogger(__name__)


class DataQualityError(RuntimeError):
    """A cleaning step dropped more rows than expected: the input has likely changed."""


def _drop_rows(df: pd.DataFrame, mask: pd.Series, reason: str, max_fraction: float) -> pd.DataFrame:
    """Drop the rows in ``mask``, log how many, and fail if they are too many.

    Every row-dropping step goes through here so that a change in the source
    data (a renamed field, a new format) stops the run instead of silently
    emptying the dataset.
    """
    n, total = int(mask.sum()), len(df)
    fraction = n / total if total else 0.0
    logger.info("Dropping %d rows: %s (%.2f%% of %d)", n, reason, fraction * 100, total)
    if fraction > max_fraction:
        raise DataQualityError(
            f"Dropped {n} of {total} rows ({fraction:.1%}) for '{reason}', "
            f"above the {max_fraction:.0%} limit: check the source data"
        )
    return df[~mask]

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

# Each entry: [column_name, canonical_value, [list of equivalent raw values]]
# Values are matched by _category_key, so variants that only differ in case,
# accents, punctuation, apostrophes, "m2"/"m²" or whitespace need not be listed.
SAME_MEANING_VALUES = [
    ["us_edifici", "Terciari", ["Terciario"]],
    ["us_edifici", "Bloc d'habitatges", ["Bloque de viviendas"]],
    [
        "us_edifici",
        "Bloc d'habitatges plurifamiliar",
        ["Bloque de viviendas plurifamiliar"],
    ],
    ["us_edifici", "Habitatge unifamiliar", ["Vivienda unifamiliar"]],
    [
        "us_edifici",
        "Habitatge individual en bloc d'habitatges",
        ["Vivienda individual en bloque de viviendas"],
    ],
    ["motiu", "Lloguer", ["Alquiler"]],
    [
        "motiu",
        "Sol·licitud d'ajuts",
        ["Solicitud de ayudas", "Sol·licitut d'ajuts"],
    ],
    ["motiu", "Compravenda", ["Compra o Venda", "Compra o Venta", "Compraventa"]],
    [
        "motiu",
        "Certificació voluntària",
        [
            "Certificación voluntaria",
            "Certificaci� volunt�ria",
            "Certificaci�n voluntaria",
        ],
    ],
    [
        "motiu",
        "Altres",
        [
            "Altres (cap de les anteriores opcions)",
            "Otros (ninguna de las anteriores opciones)",
            "Nova construcció o gran rehabilitació",
            "Nova construcció",
            "Nueva construcción",
            "Nueva construcción o gran rehabilitación",
            "Nova construcció - ampliació amb entitat jurídica independent",
            "Nueva construcción - ampliación con entidad jurídica independiente",
            "Renovació (en cas de caducitat de l'antic certificat energètic)",
            "Renovación (en caso de caducidad del antiguo certificado energético)",
            "Edifici existent de l'administració pública",
            "Edificio existente de la administración pública",
            "Edificis o parts d'edificis on es realitzin reformes o ampliacions",
            "Edificios o partes de edificis en los que se realicen reformas o ampliaciones",
            "Edificios o partes de edificios donde se realizan reformas o ampliaciones",
            "Complement a informe d'avaluació de l'edifici (IEE) o a inspecció tècnica de l'edifici (ITE)",
            "Complemento al informe de evaluación del edificio (IEE) o a inspección técnica del edificio (ITE)",
            "Complemento a informe de avaluación del edificio (IEE) o a inspección técnica del edificio (ITE)",
            "Edificis o parts d'edificis (+500 m²) amb ús administratiu, sanitari, comercial, docent, restauració",
            "Edificios o partes de edificios (+500 m²) de uso administrativo, sanitario, comercial, docente, restauración",
            "Edificios o partes de edificios (+500 m²) con uso administrativo, sanitario, comercial, docente, restauración",
            "Informe d'avaluació de l'Edifici (IEE)",
            "Informe de evaluación del Edificio (IEE)",
        ],
    ],
    [
        "normativa",
        "Abans de 1979",
        ["Antes de 1979", "Anterior a la NBE-CT-79"],
    ],
    ["normativa", "Altres", ["0"]],
]

CATEGORICAL_COLUMNS_TO_ENCODE = ["eina", "motiu", "us_edifici", "normativa"]

COLLAPSE_TO_TOP_N = 6
COLLAPSE_ALTRES_VALUES = {
    "motiu": "Altres",
    "normativa": "Altres",
}

QUALIFICATIONS_NUMERICAL_EQUIVALENCE = {
    "A": 1,
    "B": 2,
    "C": 3,
    "D": 4,
    "E": 5,
    "F": 6,
    "G": 7,
}

PROVINCIES_DICT = {
    "08": "Barcelona",
    "17": "Girona",
    "25": "Lleida",
    "43": "Tarragona",
}

# Bounding box around Catalonia (WGS84); points outside it are bad coordinates
CATALONIA_BBOX = {"lat": (40.5, 42.9), "lon": (0.1, 3.4)}

# Largest share of rows each cleaning step may drop before the run fails
MAX_DROP_NO_COORDS = 0.05
MAX_DROP_OUTSIDE_BBOX = 0.01
MAX_DROP_BAD_DATE = 0.01
MAX_DROP_NO_SECTION = 0.01
MAX_DROP_OUTLIERS = 0.05

# INE table codes for the household income (renda) dataset
RENDES_TABLE_CODES = [30896, 31079, 31016, 31223]

# Year to retain when subsetting the income pivot table
RENDES_YEAR = "2022"

# ---------------------------------------------------------------------------
# Reference-data loading
# ---------------------------------------------------------------------------


def build_municipi_dict() -> dict:
    """Fetch the idescat municipality/comarca hierarchy and return a lookup dict.

    Returns a dict keyed by 6-digit municipality code (``codi_poblacio``), each
    value containing ``"municipi"``, ``"codi_comarca"``, and ``"comarca"`` keys.
    Raises ``requests.HTTPError`` on a non-2xx response.
    """
    url = "https://www.idescat.cat/codis/?id=50&n=10&lang=es&f=ssv"
    response = requests.get(url)
    response.raise_for_status()

    df_comarques = pd.read_csv(io.StringIO(response.text), sep=";", skiprows=3)

    municipi_dict: dict = {}
    current_comarca: dict = {}

    for _, row in df_comarques.iterrows():
        if row["Nivell"] == "Comarca":
            current_comarca = {
                "codi": str(row["Codi"]).zfill(2),
                "nom": row["Nom"],
            }
        elif row["Nivell"] == "Municipi":
            municipi_dict[str(row["Codi"]).zfill(6)] = {
                "municipi": row["Nom"],
                "codi_comarca": current_comarca["codi"],
                "comarca": current_comarca["nom"],
            }

    return municipi_dict


# ---------------------------------------------------------------------------
# Data-cleaning functions
# ---------------------------------------------------------------------------


def delete_nas(df: pd.DataFrame) -> pd.DataFrame:
    """Drop rows that lack coordinates or an entry date, or lie outside Catalonia.

    Rows without ``data_entrada`` cannot be placed on the observatory's
    timeline, so they are discarded rather than kept with an unknown date.
    Coordinates are ``latitud`` / ``longitud``, which also locate the points on
    the map (see ``generate_mundissec``).
    """
    for column in ("latitud", "longitud"):
        df[column] = pd.to_numeric(df[column], errors="coerce")
    df = _drop_rows(
        df, df["latitud"].isna() | df["longitud"].isna(), "no coordinates", MAX_DROP_NO_COORDS
    )
    df = _drop_rows(df, df["data_entrada"].isna(), "no data_entrada", MAX_DROP_BAD_DATE)
    (lat_min, lat_max), (lon_min, lon_max) = CATALONIA_BBOX["lat"], CATALONIA_BBOX["lon"]
    outside = ~(
        df["latitud"].between(lat_min, lat_max) & df["longitud"].between(lon_min, lon_max)
    )
    return _drop_rows(df, outside, "coordinates outside Catalonia", MAX_DROP_OUTSIDE_BBOX)


def _check_utm_agreement(df: pd.DataFrame, points: gpd.GeoSeries) -> None:
    """Log how well the API's UTM coordinates agree with its latitude/longitude.

    Only a consistency check: MUNDISSEC is derived from lat/lon. Both describe
    the same point (0 m apart until December 2026, when the portal published
    ``utm_x`` / ``utm_y`` without their decimal point). A disagreement means one
    of the two was corrupted upstream; the bounding-box and census-section
    limits catch it if lat/lon are the broken ones.
    """
    if "utm_x" not in df.columns or "utm_y" not in df.columns:
        logger.warning("UTM check skipped: utm_x / utm_y not in the raw data")
        return
    utm_x = pd.to_numeric(df["utm_x"], errors="coerce")
    utm_y = pd.to_numeric(df["utm_y"], errors="coerce")
    has_utm = utm_x.notna() & utm_y.notna()
    utm_points = gpd.GeoSeries(
        gpd.points_from_xy(utm_x[has_utm], utm_y[has_utm]), index=df.index[has_utm], crs=points.crs
    )
    agree = int((utm_points.distance(points[has_utm]) <= 1.0).sum())
    total = int(has_utm.sum())
    share = agree / total if total else 1.0
    logger.info("UTM check: %d of %d rows within 1 m of their lat/lon (%.2f%%)", agree, total, share * 100)
    if share < 0.99:
        logger.warning(
            "UTM coordinates disagree with lat/lon for %.1f%% of rows: the source's "
            "utm_x / utm_y look corrupted. MUNDISSEC is derived from lat/lon, so the "
            "run continues.",
            (1 - share) * 100,
        )


def generate_mundissec(df: pd.DataFrame) -> pd.DataFrame:
    """Spatially join certificates to census sections and append MUNDISSEC.

    Reads the shapefile bundled in ``static/bseccenv10sh1f1_20240101_0.zip``,
    extracts it, then performs a point-in-polygon join using ``latitud`` /
    ``longitud`` (WGS84) reprojected to the shapefile's CRS (ETRS89 / UTM 31N).
    These are the coordinates the map draws each point at, so a point and the
    section it is counted in always agree. The API's ``utm_x`` / ``utm_y`` are
    only cross-checked (``_check_utm_agreement``).
    """
    logger.info("Generating MUNDISSEC...")

    zip_path = "static/bseccenv10sh1f1_20240101_0.zip"
    extract_path = "static/seccions-censals"

    with zipfile.ZipFile(zip_path, "r") as zip_ref:
        zip_ref.extractall(extract_path)

    shp_files = [
        os.path.join(extract_path, f)
        for f in os.listdir(extract_path)
        if f.endswith(".shp")
    ]
    if not shp_files:
        raise FileNotFoundError(
            f"No shapefile found in {extract_path} after extracting {zip_path}"
        )
    shapefile_path = shp_files[0]
    ceccsen = gpd.read_file(shapefile_path)

    points = gpd.GeoSeries(
        gpd.points_from_xy(df["longitud"], df["latitud"]), index=df.index, crs="EPSG:4326"
    ).to_crs(ceccsen.crs)
    _check_utm_agreement(df, points)

    mundissec_gdf = gpd.GeoDataFrame(df, geometry=points)
    full_df_mundissec = gpd.sjoin(mundissec_gdf, ceccsen, how="left", predicate="within")
    full_df_mundissec = full_df_mundissec.drop(columns=["index_right"])

    duplicated = full_df_mundissec.index.duplicated(keep="first")
    if duplicated.any():
        logger.warning("%d points matched more than one census section; keeping the first", duplicated.sum())
        full_df_mundissec = full_df_mundissec[~duplicated]

    return full_df_mundissec


def rename_columns(df: pd.DataFrame, renamings: dict) -> pd.DataFrame:
    """Rename raw API column names to shorter, consistent names."""
    logger.info("Renaming columns...")
    rename_dict = {col: renamings[col] for col in renamings if col in df.columns}
    return df.rename(columns=rename_dict)


def reduce_columns(df: pd.DataFrame, columns: list) -> pd.DataFrame:
    """Keep only the columns required for downstream processing."""
    logger.info("Reducing columns...")
    return df[columns]


def cast_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Cast columns to their correct types and apply domain-level data rules.

    Specific rules applied:
    - ``data_entrada`` is parsed as a date and snapped to month-start; rows
      whose date cannot be parsed are dropped.
    - Rows with a null MUNDISSEC (no spatial match) are dropped.
    - Energy/emissions qualifications are mapped to an ordinal integer scale.
    - ``cost_energia`` values of 0 when ``energia_primaria`` > 0 are treated as
      missing data, since a building with energy use cannot have zero cost.
    """
    logger.info("Casting columns to their correct types...")
    df = df.copy()

    # The API returns ISO timestamps with varying precision (with or without
    # time / milliseconds). format="ISO8601" accepts all of them; inferring a
    # single format from the first row would coerce the rest to NaT, and
    # dayfirst=True would swap day and month whenever the day is <= 12.
    df["data_entrada"] = pd.to_datetime(df["data_entrada"], format="ISO8601", errors="coerce")
    df = _drop_rows(df, df["data_entrada"].isna(), "unparseable data_entrada", MAX_DROP_BAD_DATE)
    # Keep the exact day for deduplication ("certified on the same day" rules
    # in assign_property_key); it is dropped before saving.
    df["data_entrada_dia"] = df["data_entrada"].dt.normalize()
    df["data_entrada"] = df["data_entrada"].dt.to_period("M").dt.to_timestamp()

    # Normally ~20 points fall in no census section polygon (on the coast or
    # the border). Many more means the coordinates are wrong.
    df = _drop_rows(df, df["MUNDISSEC"].isna(), "no census section match", MAX_DROP_NO_SECTION)
    df["MUNDISSEC"] = df["MUNDISSEC"].astype(str).str.zfill(11)

    df["qual_emissions"] = df["qual_emissions"].map(QUALIFICATIONS_NUMERICAL_EQUIVALENCE)
    df["qual_energia"] = df["qual_energia"].map(QUALIFICATIONS_NUMERICAL_EQUIVALENCE)

    # A zero cost when primary energy is positive is a data entry error
    df.loc[
        (df["cost_energia"] == 0)
        & (df["energia_primaria"] > 0)
        & df["energia_primaria"].notna(),
        "cost_energia",
    ] = pd.NA

    return df


def normalize_text_encoding(df: pd.DataFrame) -> pd.DataFrame:
    """Normalize encoding artifacts in categorical columns before label grouping.

    Converts typographic apostrophes (U+2018/U+2019) and the corrupted-apostrophe
    artifact (¿) to the ASCII apostrophe used in SAME_MEANING_VALUES, and
    double-encoded replacement characters (ï¿½) to U+FFFD.

    Only CATEGORICAL_COLUMNS_TO_ENCODE are touched: other columns are never
    grouped, and may hold non-string values that ``.str`` would turn into NaN.
    """
    logger.info("Normalizing text encoding in categorical columns...")
    df = df.copy()
    replacements = {
        "ï¿½": "�",  # double-encoded REPLACEMENT CHAR — must precede ¿ replacement
        "’": "'",   # RIGHT SINGLE QUOTATION MARK → apostrophe
        "‘": "'",   # LEFT SINGLE QUOTATION MARK → apostrophe
        "¿": "'",        # corrupted apostrophe artifact → apostrophe
    }
    for col in CATEGORICAL_COLUMNS_TO_ENCODE:
        if col not in df.columns:
            continue
        values = df[col].astype("string")
        for bad, good in replacements.items():
            values = values.str.replace(bad, good, regex=False)
        df[col] = values.astype(object).where(values.notna(), None)
    return df


def _category_key(value: str) -> str:
    """Return a comparison key that ignores case, accents and punctuation.

    "m²" is read as "m2", and anything other than ASCII letters, digits and
    spaces (apostrophes, "·", "�", "...", hyphens, brackets) is dropped, so
    e.g. "Sol·licitut", "Sol�licitut" and "Sollicitut" share a key.
    """
    value = unicodedata.normalize("NFKD", value.replace("²", "2"))
    value = "".join(c for c in value if not unicodedata.combining(c)).lower()
    value = re.sub(r"[^0-9a-z ]+", "", value)
    return " ".join(value.split())


def group_same_meaning_values(
    df: pd.DataFrame, same_meaning_values: list
) -> pd.DataFrame:
    """Replace equivalent raw label variants with a single canonical value.

    Works on a copy of the DataFrame to avoid mutating the caller's object.
    ``same_meaning_values`` is a list of ``[column, canonical, [variants]]``
    triples. Raw values are matched against the canonical value and its
    variants by ``_category_key``.
    """
    logger.info("Grouping equivalent labels...")
    df = df.copy()
    lookups: dict[str, dict[str, str]] = {}
    for column, canonical, variants in same_meaning_values:
        lookup = lookups.setdefault(column, {})
        for value in [canonical, *variants]:
            key = _category_key(value)
            if lookup.get(key, canonical) != canonical:
                raise ValueError(
                    f"{column}: {value!r} matches both {lookup[key]!r} and {canonical!r}"
                )
            lookup[key] = canonical
    for column, lookup in lookups.items():
        raw_values = df[column].dropna().unique()
        mapping = {
            raw: lookup[_category_key(raw)]
            for raw in raw_values
            if _category_key(raw) in lookup and lookup[_category_key(raw)] != raw
        }
        df[column] = df[column].replace(mapping)
    return df


def collapse_to_top_n(
    df: pd.DataFrame, column_altres: dict, n: int = 6
) -> pd.DataFrame:
    """Remap rare categories to 'Altres' so each column has at most n distinct values.

    Missing values are first filled with the canonical 'Altres' string, so
    these columns never get a separate 'No definit' category. If a column then
    has more than n distinct values, the n-1 most frequent ones (other than
    'Altres') are kept and the rest become 'Altres', leaving room for 'Altres'
    itself.
    """
    df = df.copy()
    for col, altres_value in column_altres.items():
        if col not in df.columns:
            continue
        df[col] = df[col].fillna(altres_value)
        if df[col].nunique() <= n:
            continue
        values = df[col]
        keep = values[values != altres_value].value_counts().nlargest(n - 1).index
        df[col] = df[col].where(df[col].isin(keep), other=altres_value)
    return df


def remove_outliers(df: pd.DataFrame) -> pd.DataFrame:
    """Remove negative emissions and values above the 97.5th percentile.

    Rows where ``emissions_de_co2`` is NaN also fail the ``>= 0`` check and
    are intentionally dropped here.
    """
    logger.info("Removing outliers...")
    n_before = len(df)
    df = df[df["emissions_de_co2"] >= 0]
    upper_bound = df["emissions_de_co2"].quantile(0.975)
    df = df[df["emissions_de_co2"] <= upper_bound]
    dropped = n_before - len(df)
    logger.info("Dropping %d rows: negative, missing or top-2.5%% emissions (%.2f%% of %d)",
                dropped, dropped / n_before * 100 if n_before else 0, n_before)
    # 2.5% are the top quantile by design; the rest are negative or missing
    if n_before and dropped / n_before > 0.025 + MAX_DROP_OUTLIERS:
        raise DataQualityError(
            f"Outlier removal dropped {dropped} of {n_before} rows: check emissions_de_co2"
        )
    return df


def regenerate_codes(
    df: pd.DataFrame, municipi_dict: dict, provincies_dict: dict
) -> pd.DataFrame:
    """Derive geographic codes and names from MUNDISSEC.

    MUNDISSEC is an 11-digit code structured as:
    ``[6-digit codi_poblacio][2-digit district][3-digit section]``

    Also normalises ``zona_climatica`` to the most common value per
    municipality, since individual certificates sometimes carry inconsistent
    values.
    """
    logger.info("Regenerating codes...")
    df = df.copy()

    df["codi_poblacio"] = df["MUNDISSEC"].str[:6]
    unknown = ~df["codi_poblacio"].isin(municipi_dict.keys())
    if unknown.any():
        logger.warning(
            "%d rows in %d municipalities missing from the idescat dictionary: %s",
            unknown.sum(),
            df.loc[unknown, "codi_poblacio"].nunique(),
            sorted(df.loc[unknown, "codi_poblacio"].unique())[:10],
        )

    df["codi_comarca"] = df["codi_poblacio"].map(
        lambda codi: municipi_dict.get(codi, {}).get("codi_comarca", 0)
    )

    most_common_zona = df.groupby("codi_poblacio")["zona_climatica"].agg(
        lambda x: x.mode().iloc[0] if not x.mode().empty else None
    )
    df["zona_climatica"] = df["codi_poblacio"].map(most_common_zona)

    df["codi_provincia"] = df["MUNDISSEC"].str[:2]

    df["poblacio"] = df["codi_poblacio"].map(
        lambda codi: municipi_dict.get(codi, {}).get("municipi")
    )
    df["comarca"] = df["codi_poblacio"].map(
        lambda codi: municipi_dict.get(codi, {}).get("comarca")
    )
    df["provincia"] = df["codi_provincia"].map(provincies_dict)

    return df


# ---------------------------------------------------------------------------
# Deduplication per property
#
# The register lists certificates, not properties: a property can be
# certified several times, and some cadastral references cover several
# dwellings. These functions give each certificate a ``property_key`` and keep
# the latest certificate per key. The rules are documented in
# assign_property_key; src/metodologia.md ("Deduplicació de certificats")
# explains them in plain language for the public: keep both in step.
# ---------------------------------------------------------------------------

CADASTRAL_CHECK_WEIGHTS = [13, 15, 12, 5, 4, 17, 9, 21, 3, 7, 1]
CADASTRAL_CHECK_LETTERS = "MQWERTYUIOPASDFGHJKLBZX"

# us_edifici values (after group_same_meaning_values) for whole-block certificates
BLOC_US_EDIFICI = {"Bloc d'habitatges", "Bloc d'habitatges plurifamiliar"}

# Two floor areas are "the same property" if they differ by at most this share
AREA_TOLERANCE = 0.10

# Floor (pis) spellings mapped to one canonical token
FLOOR_VARIANTS = {
    "BX": ["BX", "BJ", "B", "BAIX", "BAIXOS", "BAJO", "BAJOS", "PB", "0", "LOC", "LOCAL"],
    "EN": ["EN", "ENT", "ENTL", "ENTRESOL", "ENTLO", "ENTRESUELO"],
    "PR": ["PR", "PRAL", "PPAL", "PRINCIPAL"],
    "AT": ["AT", "ATIC", "ATICO"],
}
_FLOOR_LOOKUP = {v: canonical for canonical, vs in FLOOR_VARIANTS.items() for v in vs}

# Ordinal suffixes written after a number (1r, 2n, 3er, 4t, 6è, 1a, 2º, 2ª...)
_ORDINAL_RE = re.compile(r"^(\d+)(?:ERA|ERO|ER|ND|NA|NO|R|N|T|E|A|O)$")

# Leading minus before a floor number (-1, - 2, −1): a floor below ground
_BELOW_GROUND_RE = re.compile(r"^\s*[-\u2212]\s*(?=\d)")

# Helper columns used only by the deduplication; dropped before saving
DEDUP_HELPER_COLUMNS = ["escala", "pis", "porta", "num_cas", "data_entrada_dia", "property_key"]


def _cadastral_char_value(char: str) -> int:
    """Value of one reference character for the check-character sum."""
    if char.isdigit():
        return int(char)
    if char == "Ñ":
        return 15
    offset = ord(char) - ord("A")
    # A–N -> 1–14, O–Z -> 16–27 (15 is Ñ)
    return offset + 1 if char <= "N" else offset + 2


def _cadastral_ref_is_valid(ref: str) -> bool:
    """Check the two control characters of a 20-character cadastral reference.

    Catastro algorithm: chars 1–7 + 15–18 give the first control character and
    chars 8–14 + 15–18 the second. Each set of 11 characters is weighted by
    ``CADASTRAL_CHECK_WEIGHTS``; the sum mod 23 indexes
    ``CADASTRAL_CHECK_LETTERS``.
    """
    if len(ref) != 20 or not re.fullmatch(r"[0-9A-ZÑ]{18}[A-Z]{2}", ref):
        return False
    unit = ref[14:18]
    for part, control in ((ref[0:7] + unit, ref[18]), (ref[7:14] + unit, ref[19])):
        total = sum(w * _cadastral_char_value(c) for w, c in zip(CADASTRAL_CHECK_WEIGHTS, part))
        if CADASTRAL_CHECK_LETTERS[total % 23] != control:
            return False
    return True


def _canonical_floor(token: str) -> str:
    """Map ground-floor, entresòl, principal and àtic spellings to one token."""
    return _FLOOR_LOOKUP.get(token, token)


def _normalize_unit_field(value, is_floor: bool) -> str:
    """Normalize a floor (pis) or door (porta) value for comparison.

    Uppercase, strip accents and punctuation, drop ordinal suffixes after
    digits and leading zeros (``06`` and ``6è`` both become ``6``). Floor values
    also go through ``_canonical_floor``, and a leading minus marks a floor
    below ground (``-1``, ``-01`` and ``-1º`` become ``S1``, never ``1``).
    Separate parts stay separated by a space (``1 2`` is not ``12``). Blank or
    missing values give ``""``.
    """
    if value is None or (isinstance(value, float) and pd.isna(value)) or value is pd.NA:
        return ""
    text = unicodedata.normalize("NFKD", str(value))
    text = "".join(c for c in text if not unicodedata.combining(c)).upper()
    below_ground = False
    if is_floor:
        sign = _BELOW_GROUND_RE.match(text)
        if sign:
            below_ground = True
            text = text[sign.end():]
    tokens = re.split(r"[^0-9A-Z]+", text)
    out = []
    for token in tokens:
        if not token:
            continue
        match = _ORDINAL_RE.match(token)
        if match:
            token = match.group(1)
        if token.isdigit():
            token = str(int(token))
            if below_ground:
                token = "S" + token
                below_ground = False
        if is_floor:
            token = _canonical_floor(token)
        out.append(token)
    return " ".join(out)


def _normalize_unique(series: pd.Series, is_floor: bool) -> pd.Series:
    """Apply ``_normalize_unit_field`` once per distinct value."""
    values = series.astype(object)
    mapping = {v: _normalize_unit_field(v, is_floor) for v in values.dropna().unique()}
    return values.map(mapping).fillna("").astype(object)


def _areas_close(a, b) -> bool:
    """True when two floor areas differ by at most ``AREA_TOLERANCE``.

    A missing area can't tell properties apart, so it counts as close.
    """
    if pd.isna(a) or pd.isna(b):
        return True
    high = max(a, b)
    return high == 0 or abs(a - b) <= AREA_TOLERANCE * high


def _split_by_area(df: pd.DataFrame, candidates: pd.Series) -> tuple[pd.Series, int]:
    """Rule 5: split keys with a blank floor/door that have 2+ certificates on one day.

    Certificates are visited in date order. Each one joins an existing
    sub-unit when its floor area is within ``AREA_TOLERANCE`` of the sub-unit
    and the sub-unit has no certificate on that day; otherwise it starts a new
    sub-unit (``key~n``). When unsure, certificates stay separate.

    Returns the updated ``property_key`` series and the number of sub-units
    created.
    """
    keys = df["property_key"].copy()
    subset = df.loc[candidates, ["property_key", "data_entrada_dia", "metres_cadastre"]]
    same_day = subset.duplicated(["property_key", "data_entrada_dia"], keep=False)
    affected = subset.loc[same_day, "property_key"].unique()
    subset = subset[subset["property_key"].isin(affected)].sort_values(
        "data_entrada_dia", kind="stable"
    )

    created = 0
    for key, rows in subset.groupby("property_key", sort=False):
        subunits: list[list] = []  # [latest area, set of days]
        for idx, day, area in zip(rows.index, rows["data_entrada_dia"], rows["metres_cadastre"]):
            for n, subunit in enumerate(subunits):
                if day not in subunit[1] and _areas_close(subunit[0], area):
                    subunit[0] = area if pd.notna(area) else subunit[0]
                    subunit[1].add(day)
                    break
            else:
                n = len(subunits)
                subunits.append([area, {day}])
            if n:
                keys.at[idx] = f"{key}~{n}"
        created += len(subunits) - 1
    return keys, created


def _merge_into_sibling_units(
    df: pd.DataFrame, low_mask: pd.Series, high_mask: pd.Series
) -> tuple[pd.Series, int]:
    """Rule 6: divided parcels.

    A ``0001`` certificate whose parcel (first 14 characters) also has
    ``0002``+ references, and whose floor/door matches the floor/door of
    exactly one of those sibling properties, takes the sibling's key: it is a
    flat certified under the first unit's reference. With several matching
    siblings it stays separate.

    Returns the updated ``property_key`` series and the number of
    certificates merged.
    """
    keys = df["property_key"].copy()
    siblings = (
        df.loc[high_mask, ["parcel", "unit", "property_key"]]
        .drop_duplicates()
        .groupby(["parcel", "unit"])["property_key"]
        .agg(["nunique", "first"])
    )
    siblings = siblings[siblings["nunique"] == 1]["first"].rename("sibling_key")
    if siblings.empty:
        return keys, 0

    low = df.loc[low_mask, ["parcel", "unit"]]
    matched = low.join(siblings, on=["parcel", "unit"])["sibling_key"].dropna()
    keys.loc[matched.index] = matched
    return keys, len(matched)


def assign_property_key(df: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Give each certificate a ``property_key`` (rules 1–6 below; summarized for the public in src/metodologia.md).

    1. Normalize the reference (uppercase, no spaces) and validate its control
       characters. Certificates without a reference are each their own
       property (``NOREF#<num_cas>``).
    2. Unit code ``0002`` or higher: the key is the reference. Exception: if
       two certificates on the same day have different floor/door and floor
       areas more than 10% apart, the whole reference is split by floor/door.
    3. Unit code ``0000``/``0001``, 14-character (parcel-only) or invalid
       references: the key is ``ref#floor|door`` (``escala`` ignored). A blank
       floor/door takes the reference's only non-blank one, if there is
       exactly one.
    4. Whole-block certificates get ``ref#BLOC``.
    5. Keys with a blank floor/door and 2+ certificates on the same day are
       split by floor area (``_split_by_area``).
    6. Divided parcels: ``0001`` flats matching a sibling ``0002``+ property
       are merged into it (``_merge_into_sibling_units``).

    Requires ``us_edifici`` to be already unified (``group_same_meaning_values``)
    and the ``data_entrada_dia`` column from ``cast_columns``.

    Returns:
        ``(df, stats)``: the DataFrame with ``property_key`` and ``ref_norm``
        columns, and a dict of per-rule counters.
    """
    logger.info("Assigning property keys...")
    df = df.copy()

    ref = (
        df["referencia_cadastral"]
        .astype("string")
        .str.upper()
        .str.replace(r"\s+", "", regex=True)
    ).astype(object)
    ref = ref.where(ref.notna() & (ref != ""), None)
    df["ref_norm"] = ref
    ref_text = ref.fillna("")  # for string concatenation

    # Rule 1: classify references
    has_ref = ref.notna()
    validity = {r: _cadastral_ref_is_valid(r) for r in ref.dropna().unique()}
    valid = ref.map(validity).eq(True)
    length = ref.str.len()
    unit_code = ref.str[14:18]
    unit_low = valid & unit_code.isin(["0000", "0001"])
    unit_high = valid & ~unit_low
    parcel_only = has_ref & ~valid & (length == 14)
    invalid = has_ref & ~valid & ~parcel_only
    logger.info(
        "References: %d unit 0002+, %d unit 0000/0001, %d parcel-only (14 chars), "
        "%d invalid, %d missing",
        unit_high.sum(), unit_low.sum(), parcel_only.sum(), invalid.sum(), (~has_ref).sum(),
    )

    pis = _normalize_unique(df["pis"], is_floor=True)
    porta = _normalize_unique(df["porta"], is_floor=False)
    unit = (pis + "|" + porta).where((pis != "") | (porta != ""), "")
    is_bloc = df["us_edifici"].isin(BLOC_US_EDIFICI)

    # Rule 2 exception: same-day certificates of a 0002+ reference with
    # different floor/door and clearly different floor areas
    probe = pd.DataFrame(
        {
            "ref": ref,
            "day": df["data_entrada_dia"],
            "unit": unit,
            "area": df["metres_cadastre"],
        }
    )[unit_high & ~is_bloc & (unit != "")]
    by_day = probe.groupby(["ref", "day"]).agg(
        units=("unit", "nunique"), area_min=("area", "min"), area_max=("area", "max")
    )
    split_high = by_day[
        (by_day["units"] > 1)
        & (by_day["area_max"] - by_day["area_min"] > AREA_TOLERANCE * by_day["area_max"])
    ].index.get_level_values("ref").unique()
    split_high_mask = unit_high & ref.isin(split_high)

    # Rule 3: split by floor/door; fill a blank floor/door when the reference
    # has exactly one non-blank one
    split_mask = (unit_low | parcel_only | invalid | split_high_mask) & ~is_bloc
    nonblank = pd.DataFrame({"ref": ref, "unit": unit})[split_mask & (unit != "")]
    unit_counts = nonblank.groupby("ref")["unit"].agg(["nunique", "first"])
    only_unit = unit_counts.loc[unit_counts["nunique"] == 1, "first"]
    fill = split_mask & (unit == "") & ref.isin(only_unit.index)
    unit = unit.where(~fill, ref.map(only_unit))
    df["unit"] = unit

    num_cas = df["num_cas"].astype(object)
    noref_ids = num_cas.where(num_cas.notna(), pd.Series(df.index, index=df.index).map("row{}".format))
    key = ref.astype(object)  # rule 2: unit 0002+ keeps the reference
    key = key.where(~split_mask, ref_text + "#" + unit)  # rule 3
    key = key.where(~(is_bloc & has_ref), ref_text + "#BLOC")  # rule 4
    key = key.where(has_ref, "NOREF#" + noref_ids.astype(str))  # rule 1
    df["property_key"] = key

    # Rule 5: residual split of keys with no floor/door, by floor area
    blank_unit_rows = has_ref & (unit == "")
    keys_all_blank = (
        pd.DataFrame({"key": key, "blank": blank_unit_rows})[has_ref]
        .groupby("key")["blank"]
        .all()
    )
    keys_all_blank = keys_all_blank[keys_all_blank].index
    candidates = has_ref & key.isin(keys_all_blank)
    df["property_key"], area_splits = _split_by_area(df, candidates)

    # Rule 6: divided parcels
    df["parcel"] = ref_text.str[:14]
    df["property_key"], sibling_merges = _merge_into_sibling_units(
        df,
        low_mask=unit_low & ~is_bloc & (unit != ""),
        high_mask=unit_high & ~is_bloc & (unit != ""),
    )
    df = df.drop(columns=["unit", "parcel"])

    stats = {
        "references_unit_0002_plus": int(unit_high.sum()),
        "references_unit_0001": int(unit_low.sum()),
        "references_parcel_only": int(parcel_only.sum()),
        "references_invalid": int(invalid.sum()),
        "references_missing": int((~has_ref).sum()),
        "rule2_references_split": int(len(split_high)),
        "rule3_blank_unit_filled": int(fill.sum()),
        "rule4_block_certificates": int((is_bloc & has_ref).sum()),
        "rule5_area_subunits_created": int(area_splits),
        "rule6_sibling_merges": int(sibling_merges),
    }
    logger.info("Property-key rule counters: %s", stats)
    return df, stats


def keep_latest_per_property(df: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Rule 7: keep the latest certificate per ``property_key``.

    Sorting by the exact entry day is stable, so certificates entered on the
    same day keep the source order and the last one wins. Logs the number of
    certificates, of distinct references (each certificate without a
    reference counted separately) and of properties, all on the same frame.
    """
    logger.info("Keeping the latest certificate per property...")
    certificates = len(df)
    has_ref = df["ref_norm"].notna()
    per_reference = int(df.loc[has_ref, "ref_norm"].nunique() + (~has_ref).sum())

    df = (
        df.sort_values("data_entrada_dia", kind="stable")
        .drop_duplicates("property_key", keep="last")
        .sort_index()
        .drop(columns=["ref_norm"])
    )
    stats = {
        "certificates_after_cleaning": certificates,
        "per_reference": per_reference,
        "per_property": len(df),
        "removed_as_recertifications": certificates - len(df),
        # The source leaves the emissions grade blank on some certificates
        "missing_qual_emissions": int(df["qual_emissions"].isna().sum()),
    }
    logger.info(
        "Certificates: %d, latest per reference: %d, latest per property: %d",
        certificates, per_reference, len(df),
    )
    return df, stats


def encode_categorical_columns(
    df: pd.DataFrame, categorical_columns: list
) -> tuple[pd.DataFrame, dict]:
    """Label-encode categorical columns and return the mapping for later use.

    Fills NaN values with ``"No definit"`` before encoding so that missing
    data becomes its own category rather than causing an error.

    Returns:
        A tuple of ``(encoded_df, label_mapping)`` where ``label_mapping`` is a
        dict keyed by column name whose values map integer codes back to their
        original label strings.
    """
    logger.info("Encoding categorical columns...")
    df = df.copy()
    label_mapping: dict = {}

    for column in categorical_columns:
        if column not in df.columns:
            continue
        df[column] = df[column].fillna("No definit")
        encoder = LabelEncoder()
        df[column] = encoder.fit_transform(df[column])
        label_mapping[column] = {
            str(i): cls for i, cls in enumerate(encoder.classes_)
        }

    return df, label_mapping


# ---------------------------------------------------------------------------
# Income (renda) dataset functions
# ---------------------------------------------------------------------------


def _get_ine_json(url: str, params: dict, retries: int = 20, wait: int = 60) -> list:
    """GET an INE endpoint, retrying while INE answers 202 'Petición en proceso'.

    INE builds large tables on demand and answers 202 with a status dict until
    the table is ready, which can take a few minutes.

    Raises:
        ``requests.HTTPError`` on a non-2xx response, ``RuntimeError`` if the
        table is still not ready after ``retries`` attempts or the payload is
        not a list.
    """
    for attempt in range(1, retries + 1):
        response = requests.get(url, params=params, timeout=300)
        if response.status_code == 202:
            logger.info(
                f"INE still building {url} (attempt {attempt}/{retries}), "
                f"retrying in {wait}s..."
            )
            time.sleep(wait)
            continue
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, list):
            raise RuntimeError(f"Unexpected INE response for {url}: {data!r:.200}")
        return data
    raise RuntimeError(f"INE table {url} not ready after {retries} attempts")


def fetch_rendes_data(
    code: int, municipis_map: dict
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Fetch one INE income table and split records into section/municipality frames.

    Args:
        code: INE table identifier.
        municipis_map: Mapping from INE municipality code (5 digits) to idescat
            code (6 digits, with check digit). Section codes are translated by
            swapping their 5-digit municipality prefix; unknown codes are kept.

    Returns:
        A tuple ``(seccions_df, municipis_df)`` of long-format DataFrames with
        columns ``["codi", "indicador", "any", "valor"]``.

    Raises:
        ``requests.HTTPError`` on a non-2xx response, ``RuntimeError`` if INE
        never finishes building the table (see ``_get_ine_json``).
    """
    url = f"https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/{code}"
    data = _get_ine_json(url, params={"tip": "AM"})

    seccions_records: list = []
    municipis_records: list = []

    for item in data:
        meta = item.get("MetaData", [])
        if not meta:
            continue

        var = meta[0].get("T3_Variable")
        if var not in ("Secciones", "Municipios"):
            continue

        code_short = meta[0]["Codigo"]
        if var == "Secciones":
            mun = municipis_map.get(code_short[:5])
            key = mun + code_short[5:] if mun else code_short
            records = seccions_records
        else:
            key = municipis_map.get(code_short, code_short)
            records = municipis_records

        indicador = next(
            (m["Nombre"] for m in meta if m["T3_Variable"] == "SALDOS CONTABLES"),
            None,
        )
        if not indicador:
            continue

        for entry in item.get("Data", []):
            records.append(
                {
                    "codi": key,
                    "indicador": indicador,
                    "any": entry["Anyo"],
                    "valor": entry["Valor"],
                }
            )

    return pd.DataFrame(seccions_records), pd.DataFrame(municipis_records)


def get_rendes_dataset(
    municipi_dict: dict,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Fetch and pivot household income data for census sections and municipalities.

    Fetches the four INE income tables, aligns their codes with the idescat
    codes in ``municipi_dict``, concatenates results, and pivots to a wide
    format retaining only the ``RENDES_YEAR`` columns.

    Returns:
        A tuple ``(renta_seccions_df, renta_municipis_df)``.
    """
    # INE municipality codes are idescat codes without the trailing check digit
    municipis_map = {code[:-1]: code for code in municipi_dict}

    # Fetch all four income tables
    all_results = [
        fetch_rendes_data(code, municipis_map)
        for code in RENDES_TABLE_CODES
    ]

    seccions_all = pd.concat([r[0] for r in all_results], ignore_index=True)
    municipis_all = pd.concat([r[1] for r in all_results], ignore_index=True)

    def pivot_dataset(df: pd.DataFrame) -> pd.DataFrame:
        df_pivot = df.pivot_table(
            index="codi",
            columns=["indicador", "any"],
            values="valor",
        )
        df_pivot.columns = [f"{col[0]}_{col[1]}" for col in df_pivot.columns]
        return df_pivot.reset_index()

    renta_seccions_df = pivot_dataset(seccions_all)
    renta_municipis_df = pivot_dataset(municipis_all)

    # Retain only the target year plus the join key
    # Split on the last underscore to avoid false matches in indicator names
    year_cols = [
        col
        for col in renta_seccions_df.columns
        if col != "codi" and col.rsplit("_", 1)[-1] == RENDES_YEAR
    ]
    subset_columns = ["codi"] + year_cols

    return renta_seccions_df[subset_columns], renta_municipis_df[subset_columns]


# ---------------------------------------------------------------------------
# Aggregation
# ---------------------------------------------------------------------------


def aggregate_by_level(df: pd.DataFrame, level: str) -> pd.DataFrame:
    """Compute summary statistics for all certificates grouped by geographic level.

    Args:
        df: Cleaned certificates DataFrame containing the aggregation column.
        level: Column name to group by (e.g. ``"MUNDISSEC"``, ``"codi_poblacio"``).

    Returns:
        A DataFrame with one row per group and columns for count, mean/total
        emissions, qualification means, energy, surface area, and cost.
    """
    return (
        df.groupby(level)
        .agg(
            count=pd.NamedAgg(column="emissions_de_co2", aggfunc="count"),
            mean_emissions=pd.NamedAgg(column="emissions_de_co2", aggfunc="mean"),
            total_emissions=pd.NamedAgg(column="emissions_totals", aggfunc="sum"),
            mean_energy_qual=pd.NamedAgg(column="qual_energia", aggfunc="mean"),
            mean_emissions_qual=pd.NamedAgg(column="qual_emissions", aggfunc="mean"),
            total_primary_energy=pd.NamedAgg(column="energia_primaria", aggfunc="sum"),
            mean_primary_energy=pd.NamedAgg(column="energia_primaria", aggfunc="mean"),
            total_surface=pd.NamedAgg(column="metres_cadastre", aggfunc="sum"),
            mean_surface=pd.NamedAgg(column="metres_cadastre", aggfunc="mean"),
            total_cost=pd.NamedAgg(column="cost_energia", aggfunc="sum"),
            mean_cost=pd.NamedAgg(column="cost_energia", aggfunc="mean"),
        )
        .reset_index()
    )


# ---------------------------------------------------------------------------
# Orchestration
# ---------------------------------------------------------------------------


def process_certificates_dataset(
    df: pd.DataFrame, municipi_dict: dict
) -> tuple[pd.DataFrame, dict, dict]:
    """Run the full cleaning pipeline on the raw certificates DataFrame.

    Steps (in order):
    1. Drop rows with missing coordinates or entry date, or outside Catalonia.
    2. Spatial join of lat/lon to census section polygons (generates MUNDISSEC).
    3. Rename raw API columns to short names.
    4. Keep only the columns needed downstream.
    5. Cast types and apply domain rules.
    6. Re-derive geographic codes from MUNDISSEC.
    7. Unify equivalent label variants.
    8. Assign a per-property key (``assign_property_key``).
    9. Collapse rare categories into 'Altres'.
    10. Remove statistical outliers in emissions.
    11. Keep the latest valid certificate per property, then drop the
        deduplication helper columns.
    12. Label-encode categorical columns.

    Returns:
        A tuple ``(cleaned_df, label_mapping, dedup_stats)``.
    """
    raw_certificates = len(df)
    clean_df = (
        df.pipe(delete_nas)
        .pipe(generate_mundissec)
        .pipe(rename_columns, RENAMINGS)
        .pipe(reduce_columns, COLUMNS_IN_USE)
        .pipe(cast_columns)
        .pipe(regenerate_codes, municipi_dict, PROVINCIES_DICT)
        .pipe(normalize_text_encoding)
        .pipe(group_same_meaning_values, SAME_MEANING_VALUES)
    )
    clean_df, key_stats = assign_property_key(clean_df)
    clean_df = clean_df.pipe(
        collapse_to_top_n, COLLAPSE_ALTRES_VALUES, COLLAPSE_TO_TOP_N
    ).pipe(remove_outliers)
    latest_date = clean_df["data_entrada_dia"].max()
    clean_df, latest_stats = keep_latest_per_property(clean_df)
    clean_df = clean_df.drop(columns=DEDUP_HELPER_COLUMNS)

    dedup_stats = {
        "run_date": pd.Timestamp.now(tz="UTC").strftime("%Y-%m-%d"),
        "latest_certificate_date": latest_date.strftime("%Y-%m-%d"),
        "raw_certificates": raw_certificates,
        **latest_stats,
        **key_stats,
    }

    clean_df, label_mapping = encode_categorical_columns(
        clean_df, CATEGORICAL_COLUMNS_TO_ENCODE
    )
    return clean_df, label_mapping, dedup_stats


def get_aggregated_datasets(
    certificates: pd.DataFrame,
    rendes_datasets: tuple[pd.DataFrame, pd.DataFrame],
) -> list[pd.DataFrame]:
    """Build section-, municipality-, and comarca-level aggregated datasets.

    Computes total emissions (kgCO2 * m²) before aggregating, then merges the
    household income data into the section and municipality frames.

    Returns:
        A list of three DataFrames: ``[by_section, by_mun, by_comarca]``.
    """
    certificates = certificates.copy()
    certificates["emissions_totals"] = (
        certificates["emissions_de_co2"] * certificates["metres_cadastre"]
    )

    certificates_by_section = aggregate_by_level(certificates, "MUNDISSEC")
    certificates_by_mun = aggregate_by_level(certificates, "codi_poblacio")
    certificates_by_com = aggregate_by_level(certificates, "codi_comarca")

    # Outer merge keeps income rows for places without certificates; their
    # left key is NaN, so recover it from the income code before dropping it.
    certificates_by_section = certificates_by_section.merge(
        rendes_datasets[0], left_on="MUNDISSEC", right_on="codi", how="outer"
    )
    certificates_by_section["MUNDISSEC"] = certificates_by_section["MUNDISSEC"].fillna(
        certificates_by_section["codi"]
    )
    certificates_by_section = certificates_by_section.drop(columns=["codi"])

    certificates_by_mun = certificates_by_mun.merge(
        rendes_datasets[1], left_on="codi_poblacio", right_on="codi", how="outer"
    )
    certificates_by_mun["codi_poblacio"] = certificates_by_mun["codi_poblacio"].fillna(
        certificates_by_mun["codi"]
    )
    certificates_by_mun = certificates_by_mun.drop(columns=["codi"])

    return [certificates_by_section, certificates_by_mun, certificates_by_com]


def save_data(
    certificates: pd.DataFrame,
    label_mapping: dict,
    aggregated_datasets: list[pd.DataFrame],
    municipi_dict: dict,
    dedup_stats: dict,
) -> None:
    """Persist all output files to ``src/data/``.

    ``certificates`` is already one row per property (latest valid
    certificate), see ``keep_latest_per_property``.

    Files written:
    - ``certificats.parquet`` — cleaned dataset, one row per property.
    - ``certificats-points.parquet`` — the same rows, with the columns the cluster map needs.
    - ``labels.json`` — label encoder mapping for categorical columns.
    - ``municipisDict.json`` — municipality/comarca hierarchy lookup.
    - ``seccen_aggregates.json``, ``mun_aggregates.json``, ``com_aggregates.json`` — geographic aggregations.
    - ``dedup_stats.json`` — counts from the deduplication, shown in metodologia.md.

    Note:
        pandas >= 2.2 uses Arrow-backed strings by default.  fastparquet
        cannot write Arrow string arrays, so they are cast to ``object`` first.
    """
    data_dir = "src/data"
    os.makedirs(data_dir, exist_ok=True)

    # --- certificats.parquet ---
    parquet_path = os.path.join(data_dir, "certificats.parquet")
    # Cast Arrow-backed string columns to object so fastparquet can serialise them
    str_cols = certificates.select_dtypes(include="string").columns
    if len(str_cols):
        certificates = certificates.copy()
        certificates[str_cols] = certificates[str_cols].astype(object)
    certificates.to_parquet(parquet_path, engine="fastparquet", compression="GZIP")
    logger.info("Data cleaned and saved to %s", parquet_path)

    # --- labels.json ---
    labels_json_path = os.path.join(data_dir, "labels.json")
    with open(labels_json_path, "w") as f:
        json.dump(label_mapping, f)
    logger.info("Label mapping saved to %s", labels_json_path)

    # --- municipisDict.json ---
    municipi_dict_path = os.path.join(data_dir, "municipisDict.json")
    with open(municipi_dict_path, "w") as f:
        json.dump(municipi_dict, f)
    logger.info("Municipis dictionary saved to %s", municipi_dict_path)

    # --- certificats-points.parquet ---
    # Already one row per property (keep_latest_per_property), so the points
    # and the aggregates count the same entries. MUNDISSEC lets the region card
    # pick the buildings inside a feature (section, municipality or comarca).
    dedup_df = certificates[["referencia_cadastral", "MUNDISSEC", "latitud", "longitud", "qual_energia", "qual_emissions", "emissions_de_co2", "metres_cadastre", "us_edifici"]].copy()
    dedup_df["latitud"] = dedup_df["latitud"].round(6)
    dedup_df["longitud"] = dedup_df["longitud"].round(6)
    str_cols_pts = dedup_df.select_dtypes(include="string").columns
    if len(str_cols_pts):
        dedup_df[str_cols_pts] = dedup_df[str_cols_pts].astype(object)
    points_path = os.path.join(data_dir, "certificats-points.parquet")
    dedup_df.to_parquet(points_path, engine="fastparquet", compression="GZIP")
    logger.info("Points dataset saved to %s", points_path)

    # --- Geographic aggregation files ---
    aggregate_files = ["seccen_aggregates.json", "mun_aggregates.json", "com_aggregates.json"]
    for df, name in zip(aggregated_datasets, aggregate_files):
        out_path = os.path.join(data_dir, name)
        df.round(3).to_json(out_path, orient="records", indent=2)
        logger.info("Aggregated dataset saved to %s", out_path)

    # --- dedup_stats.json ---
    stats_path = os.path.join(data_dir, "dedup_stats.json")
    with open(stats_path, "w") as f:
        json.dump(dedup_stats, f, indent=2)
    logger.info("Deduplication statistics saved to %s", stats_path)


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------


def main() -> None:
    """Run the full data processing pipeline."""
    logger.info("Starting data processing...")

    logger.info("Building municipality dictionary...")
    municipi_dict = build_municipi_dict()

    logger.info("Loading raw certificates from static/raw_data.json...")
    df = pd.read_json("static/raw_data.json")

    certificates, label_mapping, dedup_stats = process_certificates_dataset(
        df, municipi_dict
    )

    logger.info("Fetching household income (renda) data...")
    rendes_datasets = get_rendes_dataset(municipi_dict)

    aggregated_datasets = get_aggregated_datasets(certificates, rendes_datasets)
    save_data(certificates, label_mapping, aggregated_datasets, municipi_dict, dedup_stats)

    logger.info("Data processing complete.")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        logger.exception("Data processing failed: %s", e)
        sys.exit(1)
