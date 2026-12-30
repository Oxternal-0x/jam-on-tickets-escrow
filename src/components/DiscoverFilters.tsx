import { X } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type DiscoverSearch = {
  q: string;
  category: string;
  city: string;
  date_from: string;
  date_to: string;
  price_min: string;
  price_max: string;
  quantity: number;
  delivery_method: string;
  verified_only: boolean;
  instant_delivery: boolean;
  accessibility: boolean;
  general_admission: boolean;
  sort: string;
};

export type PatchSearch = (next: Partial<DiscoverSearch>) => void;

type Props = {
  values: DiscoverSearch;
  categories: string[];
  cities: string[];
  onPatch: PatchSearch;
  onReset: () => void;
};

const DELIVERY_OPTIONS = [
  { value: "any", label: "Any delivery method" },
  { value: "mobile_transfer", label: "Digital transfer" },
];

export function DiscoverFilters({ values, categories, cities, onPatch, onReset }: Props) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl">Filters</h2>
        <Button variant="ghost" size="sm" onClick={onReset}>
          <X className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Reset
        </Button>
      </div>

      <Field label="Category" htmlFor="f-category">
        <Select
          value={values.category || "any"}
          onValueChange={(v) => onPatch({ category: v === "any" ? "" : v })}
        >
          <SelectTrigger id="f-category">
            <SelectValue placeholder="Any" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any">Any category</SelectItem>
            {categories.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field label="City" htmlFor="f-city">
        <Select
          value={values.city || "any"}
          onValueChange={(v) => onPatch({ city: v === "any" ? "" : v })}
        >
          <SelectTrigger id="f-city">
            <SelectValue placeholder="Any" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any">Any city</SelectItem>
            {cities.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="From" htmlFor="f-from">
          <Input
            id="f-from"
            type="date"
            value={values.date_from}
            onChange={(e) => onPatch({ date_from: e.target.value })}
          />
        </Field>
        <Field label="To" htmlFor="f-to">
          <Input
            id="f-to"
            type="date"
            value={values.date_to}
            onChange={(e) => onPatch({ date_to: e.target.value })}
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Min price" htmlFor="f-pmin">
          <Input
            id="f-pmin"
            type="number"
            inputMode="decimal"
            min={0}
            placeholder="$"
            value={values.price_min}
            onChange={(e) => onPatch({ price_min: e.target.value })}
          />
        </Field>
        <Field label="Max price" htmlFor="f-pmax">
          <Input
            id="f-pmax"
            type="number"
            inputMode="decimal"
            min={0}
            placeholder="$"
            value={values.price_max}
            onChange={(e) => onPatch({ price_max: e.target.value })}
          />
        </Field>
      </div>

      <Field label="Quantity" htmlFor="f-qty">
        <Input
          id="f-qty"
          type="number"
          min={1}
          max={12}
          value={values.quantity}
          onChange={(e) => onPatch({ quantity: Math.max(1, Number(e.target.value) || 1) })}
        />
      </Field>

      <Field label="Delivery method" htmlFor="f-delivery">
        <Select
          value={values.delivery_method || "any"}
          onValueChange={(v) => onPatch({ delivery_method: v === "any" ? "" : v })}
        >
          <SelectTrigger id="f-delivery">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DELIVERY_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          Options
        </legend>
        <CheckboxRow
          id="f-verified"
          label="Verified sellers only"
          checked={values.verified_only}
          onCheckedChange={(v) => onPatch({ verified_only: v })}
        />
        <CheckboxRow
          id="f-ga"
          label="General admission"
          checked={values.general_admission}
          onCheckedChange={(v) => onPatch({ general_admission: v })}
        />
        <CheckboxRow
          id="f-ada"
          label="Accessibility seating"
          checked={values.accessibility}
          onCheckedChange={(v) => onPatch({ accessibility: v })}
        />
      </fieldset>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label
        htmlFor={htmlFor}
        className="text-xs font-semibold uppercase tracking-widest text-muted-foreground"
      >
        {label}
      </Label>
      {children}
    </div>
  );
}

function CheckboxRow({
  id,
  label,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2 text-sm">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onCheckedChange(Boolean(v))} />
      <span>{label}</span>
    </label>
  );
}
