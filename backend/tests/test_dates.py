from datetime import date

import pytest

from metups.services.assistant.dates import parse_id_date

TODAY = date(2026, 12, 15)  # Selasa
MON = date(2026, 12, 14)


def one(d: date) -> tuple[date, date]:
    return d, d


# --- tanggal eksplisit ----------------------------------------------------------------------

def test_parse_dd_mm_yyyy():
    assert parse_id_date("meeting hari Senin tanggal 14-12-2026", TODAY) == one(MON)


def test_parse_slash_is_day_first():
    assert parse_id_date("12/01/2026", TODAY) == one(date(2026, 1, 12))


def test_parse_dash_is_day_first_even_when_month_could_be_the_day():
    assert parse_id_date("03-04-2026", TODAY) == one(date(2026, 4, 3))


def test_parse_dotted_date():
    assert parse_id_date("rapat 14.12.2026", TODAY) == one(MON)


def test_parse_iso_date():
    assert parse_id_date("2026-12-14", TODAY) == one(MON)


def test_parse_single_digit_day_and_month():
    assert parse_id_date("5-1-2026", TODAY) == one(date(2026, 1, 5))


@pytest.mark.parametrize("text", ["31-02-2026", "30-02-2026", "31-04-2026", "00-12-2026", "14-13-2026", "29-02-2027", "2026-02-30"])
def test_parse_impossible_date_none(text):
    assert parse_id_date(text, TODAY) is None


def test_leap_day_is_valid_in_a_leap_year():
    assert parse_id_date("29-02-2028", TODAY) == one(date(2028, 2, 29))


def test_an_impossible_date_is_not_rescued_by_another_phrase_in_the_text():
    assert parse_id_date("31-02-2026 atau kemarin", TODAY) is None


def test_two_dates_make_a_range_whatever_their_order():
    assert parse_id_date("dari 10-12-2026 sampai 14-12-2026", TODAY) == (date(2026, 12, 10), MON)
    assert parse_id_date("14-12-2026 sampai 10-12-2026", TODAY) == (date(2026, 12, 10), MON)


def test_explicit_date_wins_over_a_weekday_name():
    assert parse_id_date("Selasa 14-12-2026", TODAY) == one(MON)


# --- nama bulan -----------------------------------------------------------------------------

@pytest.mark.parametrize("text", ["14 Desember 2026", "14 des 2026", "14 DES 2026", "tanggal 14 Desember 2026 kemarin"])
def test_parse_month_names(text):
    assert parse_id_date(text, TODAY) == one(MON)


@pytest.mark.parametrize(
    ("text", "expected"),
    [("1 Januari 2026", date(2026, 1, 1)), ("17 Agustus 2026", date(2026, 8, 17)), ("5 Mei 2026", date(2026, 5, 5)), ("9 Sep 2026", date(2026, 9, 9)), ("3 Okt 2026", date(2026, 10, 3))],
)
def test_every_indonesian_month_spelling_is_known(text, expected):
    assert parse_id_date(text, TODAY) == one(expected)


def test_month_name_without_year_means_the_most_recent_occurrence_not_in_the_future():
    assert parse_id_date("14 Desember", TODAY) == one(MON)
    assert parse_id_date("20 Desember", TODAY) == one(date(2025, 12, 20))  # 20 Des 2026 belum terjadi
    assert parse_id_date("15 Desember", TODAY) == one(TODAY)  # hari ini masih dihitung


def test_month_name_with_an_impossible_day():
    assert parse_id_date("30 Februari 2026", TODAY) is None
    assert parse_id_date("30 Februari", TODAY) is None


def test_a_plain_number_is_not_a_date():
    assert parse_id_date("ada 14 orang hadir", TODAY) is None


# --- relatif --------------------------------------------------------------------------------

def test_parse_hari_ini_kemarin_besok():
    assert parse_id_date("rapat hari ini", TODAY) == one(TODAY)
    assert parse_id_date("rapat kemarin", TODAY) == one(MON)
    assert parse_id_date("rapat besok", TODAY) == one(date(2026, 12, 16))


def test_parse_is_case_insensitive():
    assert parse_id_date("KEMARIN", TODAY) == one(MON)


def test_kemarin_crosses_month_and_year_boundaries():
    assert parse_id_date("kemarin", date(2026, 1, 1)) == one(date(2025, 12, 31))
    assert parse_id_date("kemarin", date(2026, 3, 1)) == one(date(2026, 2, 28))


def test_weekday_lalu_is_strictly_before_today():
    assert parse_id_date("Senin lalu", TODAY) == one(MON)  # Selasa -> kemarin
    assert parse_id_date("Senin lalu", MON) == one(date(2026, 12, 7))  # hari Senin -> seminggu lalu
    assert parse_id_date("Jumat lalu", date(2026, 12, 16)) == one(date(2026, 12, 11))


def test_weekday_without_lalu_is_the_most_recent_one_up_to_today():
    assert parse_id_date("hari Senin", TODAY) == one(MON)
    assert parse_id_date("hari Senin", MON) == one(MON)
    assert parse_id_date("rapat Jumat", TODAY) == one(date(2026, 12, 11))


def test_minggu_is_a_week_or_a_sunday_depending_on_company():
    assert parse_id_date("minggu lalu", TODAY) == (date(2026, 12, 7), date(2026, 12, 13))
    assert parse_id_date("minggu ini", TODAY) == (MON, date(2026, 12, 20))
    assert parse_id_date("hari Minggu", TODAY) == one(date(2026, 12, 13))
    assert parse_id_date("Minggu lalu", TODAY) == (date(2026, 12, 7), date(2026, 12, 13))


def test_month_ranges():
    assert parse_id_date("bulan ini", TODAY) == (date(2026, 12, 1), date(2026, 12, 31))
    assert parse_id_date("bulan lalu", TODAY) == (date(2026, 11, 1), date(2026, 11, 30))
    assert parse_id_date("bulan lalu", date(2026, 1, 20)) == (date(2025, 12, 1), date(2025, 12, 31))


def test_no_date_in_the_text_is_none():
    assert parse_id_date("apa kabar", TODAY) is None
    assert parse_id_date("", TODAY) is None


def test_words_that_merely_contain_a_keyword_are_ignored():
    assert parse_id_date("kemarinan", TODAY) is None
    assert parse_id_date("besokan", TODAY) is None
