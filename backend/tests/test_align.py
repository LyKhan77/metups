import pytest

from metups.pipeline.align import assign_clusters
from metups.providers.base import AsrSegment, Turn


def speakers(segments, turns):
    return [spk for _, spk in assign_clusters(segments, turns)]


def test_assign_picks_largest_overlap():
    assert assign_clusters([AsrSegment(0, 10, "a")], [Turn(0, 3, "A"), Turn(3, 10, "B")])[0][1] == "B"


def test_assign_none_when_no_turn():
    assert assign_clusters([AsrSegment(0, 1, "a")], [])[0][1] is None


def test_assign_none_when_turns_do_not_overlap_the_segment():
    assert speakers([AsrSegment(10, 12, "a")], [Turn(0, 5, "A"), Turn(20, 30, "B")]) == [None]


def test_overlap_is_summed_over_all_turns_of_the_same_speaker():
    seg = AsrSegment(0, 10, "a")
    turns = [Turn(0, 3, "A"), Turn(3, 6, "B"), Turn(6, 10, "A")]  # A: 3+4=7, B: 3
    assert speakers([seg], turns) == ["A"]


def test_tie_goes_to_the_speaker_who_spoke_first():
    assert speakers([AsrSegment(0, 4, "a")], [Turn(0, 2, "A"), Turn(2, 4, "B")]) == ["A"]
    assert speakers([AsrSegment(0, 4, "a")], [Turn(2, 4, "B"), Turn(0, 2, "A")]) == ["A"]  # urutan daftar tak berpengaruh


def test_each_segment_is_assigned_independently_and_order_is_preserved():
    segs = [AsrSegment(0, 2, "x"), AsrSegment(2, 4, "y"), AsrSegment(4, 6, "z")]
    out = assign_clusters(segs, [Turn(0, 2, "A"), Turn(2, 6, "B")])
    assert [(s.text, spk) for s, spk in out] == [("x", "A"), ("y", "B"), ("z", "B")]


def test_zero_length_segment_takes_the_speaker_talking_at_that_moment():
    assert speakers([AsrSegment(5, 5, "ya")], [Turn(0, 4, "A"), Turn(4, 8, "B")]) == ["B"]


def test_zero_length_segment_outside_every_turn_is_unassigned():
    assert speakers([AsrSegment(9, 9, "ya")], [Turn(0, 4, "A")]) == [None]


def test_speaker_ids_are_opaque_strings():
    assert speakers([AsrSegment(0, 1, "a")], [Turn(0, 1, "SPEAKER_07")]) == ["SPEAKER_07"]


@pytest.mark.parametrize("n", [0, 1, 500])
def test_scales_to_many_segments(n):
    segs = [AsrSegment(i, i + 1, "t") for i in range(n)]
    turns = [Turn(i * 10, i * 10 + 10, f"S{i % 3}") for i in range(max(n // 10, 1))]
    assert len(assign_clusters(segs, turns)) == n
