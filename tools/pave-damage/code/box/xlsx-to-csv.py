#!/usr/bin/env python3
"""Cortex Vehicles export (.xlsx, first sheet) -> CSV on stdout. Used by pave-import.mjs; needs openpyxl."""
import csv, sys, datetime
import openpyxl

def cell(v):
    if v is None: return ''
    if isinstance(v, (datetime.datetime, datetime.date)): return v.strftime('%Y-%m-%d')
    if isinstance(v, float) and v.is_integer(): return str(int(v))
    return str(v)

if len(sys.argv) != 2: sys.exit('usage: xlsx-to-csv.py <file.xlsx>')
ws = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True).worksheets[0]
w = csv.writer(sys.stdout, lineterminator='\n')
for row in ws.iter_rows(values_only=True):
    if row and any(c is not None for c in row): w.writerow([cell(c) for c in row])
