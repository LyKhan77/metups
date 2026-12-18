import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import ParticipantPicker, { type DirectoryUser } from "@/components/ParticipantPicker";

const users: DirectoryUser[] = [
  { id: 1, name: "Rani Wulandari", has_voice: true },
  { id: 2, name: "Dimas Pratama", has_voice: true },
  { id: 3, name: "Budi Santoso", has_voice: false },
];

function Harness({ onChange = () => {} }: { onChange?: (ids: number[]) => void }) {
  const [value, setValue] = useState<number[]>([1]);
  return (
    <ParticipantPicker
      users={users}
      meId={1}
      value={value}
      onChange={(ids) => {
        setValue(ids);
        onChange(ids);
      }}
    />
  );
}

test("the creator is listed first, always checked, locked and marked 'kamu'", () => {
  render(<Harness />);
  const boxes = within(screen.getByRole("group", { name: "Peserta" })).getAllByRole("checkbox");
  expect(boxes[0]).toHaveAccessibleName(/Rani Wulandari/);
  expect(boxes[0]).toBeChecked();
  expect(boxes[0]).toBeDisabled();
  expect(screen.getByText("· kamu")).toBeInTheDocument();
});

test("toggling a person adds and removes them, always keeping the creator", async () => {
  const onChange = vi.fn();
  render(<Harness onChange={onChange} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("checkbox", { name: /Dimas Pratama/ }));
  expect(onChange).toHaveBeenLastCalledWith([1, 2]);
  await user.click(screen.getByRole("checkbox", { name: /Budi Santoso/ }));
  expect(onChange).toHaveBeenLastCalledWith([1, 2, 3]);
  await user.click(screen.getByRole("checkbox", { name: /Dimas Pratama/ }));
  expect(onChange).toHaveBeenLastCalledWith([1, 3]);
});

test("voice enrolment is shown per person", () => {
  render(<Harness />);
  expect(screen.getAllByText("Suara terdaftar")).toHaveLength(2);
  expect(screen.getAllByText("Belum daftar suara")).toHaveLength(1);
});

test("the explanation says who may see the recap", () => {
  render(<Harness />);
  expect(screen.getByText(/menentukan siapa yang boleh melihat rekap/i)).toBeInTheDocument();
});

test("a team with only the creator still renders", () => {
  render(<ParticipantPicker users={[users[0]]} meId={1} value={[1]} onChange={() => {}} />);
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
});
