<?php

namespace App\Support;

use InvalidArgumentException;

/** Reads a CSV with a header row (Excel's UTF-8 BOM allowed) for the onboarding import commands. */
final class CsvFile
{
    /**
     * @param  list<string>  $required  column names that must be present
     * @return array<int, array<string, string>> line number => row keyed by lower-case column name
     *
     * @throws InvalidArgumentException when the file cannot be read or a column is missing
     */
    public static function read(string $path, array $required): array
    {
        if (! is_readable($path) || ($handle = fopen($path, 'r')) === false) {
            throw new InvalidArgumentException("Cannot read {$path}.");
        }

        try {
            $header = fgetcsv($handle, escape: '');
            if (! $header) {
                throw new InvalidArgumentException('The file is empty.');
            }
            $header = array_map(fn ($h) => strtolower(trim((string) preg_replace('/^\xEF\xBB\xBF/', '', (string) $h))), $header);

            $missing = array_diff($required, $header);
            if ($missing !== []) {
                throw new InvalidArgumentException('Missing column(s): '.implode(', ', $missing));
            }

            $rows = [];
            for ($line = 2; ($values = fgetcsv($handle, escape: '')) !== false; $line++) {
                if (implode('', array_map(fn ($v) => trim((string) $v), $values)) === '') {
                    continue;
                }
                $values = array_slice(array_pad(array_map(fn ($v) => (string) $v, $values), count($header), ''), 0, count($header));
                $rows[$line] = array_combine($header, $values);
            }

            return $rows;
        } finally {
            fclose($handle);
        }
    }

    /** "1,250.00" / "1250" / "KES 1250" → 125000 cents; null when it is not a positive amount. */
    public static function cents(string $value): ?int
    {
        $value = str_ireplace([',', ' ', 'KES', 'Ksh'], '', trim($value));
        if (! preg_match('/^\d+(\.\d{1,2})?$/', $value)) {
            return null;
        }
        [$whole, $fraction] = array_pad(explode('.', $value), 2, '0');
        $cents = (int) $whole * 100 + (int) str_pad($fraction, 2, '0');

        return $cents > 0 ? $cents : null;
    }
}
