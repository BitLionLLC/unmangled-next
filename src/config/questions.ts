import type { ToolId } from "./tools";

/**
 * Follow-up questions shown on each tool's page, in the words people search with. Only say
 * what the tool does or what a source confirms, and don't repeat the rest of the page.
 */
export const questions: Record<ToolId, { q: string; a: string }[]> = {
  split: [
    { q: "How many rows can Excel open?", a: "Excel shows 1,048,576 rows per sheet, and one of them is usually the header. The limit is the same in every version since Excel 2007, however much memory the computer has." },
    { q: "Can I split a CSV by file size instead of rows?", a: "Yes. Choose “File size” and enter the largest size in MB. That suits upload forms with a limit such as 10 MB. Each file ends at the last whole row that fits." },
    { q: "How do I put the pieces back together?", a: "Use the merge tool. It keeps one header and stacks the rows, so you don’t end up with a heading in the middle of the data." },
  ],
  zeros: [
    { q: "Can I get the zeros back with a custom number format?", a: "Only for codes that all have the same length. The format 00000 makes 2134 look like 02134, but the cell still holds the number 2134. If the original CSV has the zeros, going back to it is safer." },
    { q: "Why does my UPC or tracking number show as 1.23E+11?", a: "Excel read it as a number and shortened it to fit. With 15 digits or fewer, the value is still complete, and formatting the cell as a number shows it. Beyond 15 digits, the end has been replaced with zeros." },
    { q: "Does an apostrophe in front of the number work?", a: "It works when you type a value into a cell yourself. It isn’t a good fix inside a CSV, because other programs will read the apostrophe as part of the value." },
  ],
  encoding: [
    { q: "What does ï»¿ at the start of a file mean?", a: "It’s a byte order mark, three bytes that say the text is UTF-8, shown by a program that doesn’t understand them. It’s harmless, but it can stop an import from recognizing the first column name." },
    { q: "Which encoding should I save a CSV in?", a: "UTF-8, unless the program receiving it asks for something else. It covers every language. If the file will be opened in Excel by double-clicking, include the byte order mark so that Excel recognizes it." },
    { q: "Why do only some rows look wrong?", a: "Plain letters, digits, and common punctuation are stored the same way in most encodings. Only accents, curly quotes, long dashes, and symbols such as € give the problem away." },
  ],
  duplicates: [
    { q: "Can I remove duplicates based on one column?", a: "Yes. Tick only that column, such as the email address, and rows that share its value become one group. You can also tick several, so that only the same name and the same date count as a match." },
    { q: "Can I keep the newest row instead of the first?", a: "If new rows are added at the end of your file, choose “The last row”. If they aren’t, sort the file by date before you open it here." },
    { q: "Are the removed rows lost?", a: "No. They’re saved in a second file with their line numbers, so you can check them or put them back. Your original isn’t changed." },
  ],
  columns: [
    { q: "What does “Expected 5 fields, saw 6” mean?", a: "This message comes from pandas, the Python library. It counted five columns in the first rows and then met a line with six. The line it names nearly always has a comma that should have been inside quotes." },
    { q: "Can a line break inside a cell be valid?", a: "Yes, if the whole value is in double quotes. Some simple import tools split the file at every line break anyway, and then even a correct file fails." },
    { q: "Should every row have the same number of commas?", a: "Every row should have the same number of columns. The number of commas can differ, because a comma inside quotes is part of a value." },
  ],
  merge: [
    { q: "Can I merge more than two CSV files at once?", a: "Yes, up to 50 in one go. They can have different separators and encodings, because each file is read on its own terms." },
    { q: "How can I tell which file a row came from?", a: "Turn on the option that adds a source_file column. It writes each row’s file name at the end, which helps when you need to trace a wrong value later." },
    { q: "Is this the same as a VLOOKUP or a join?", a: "No. Merging here puts rows under each other. A lookup or join adds columns from one list to matching rows in another, for example a price to each product. There’s a separate tool for that, “Match two files by ID”." },
  ],
  compare: [
    { q: "Can I compare CSV files that are in a different order?", a: "Yes. Rows are paired by the key column you choose, so their position doesn’t matter. The columns can be in a different order as well." },
    { q: "What if neither file has an ID column?", a: "Pick several columns that are unique together, such as the date, the customer, and the amount. If some combinations still repeat, those rows are listed on their own." },
    { q: "Why not use diff or a text comparison?", a: "Those compare lines of text. They’re a good choice for two files in the same order, but they can’t say that the price of one product changed, only that a line did." },
  ],
  lookup: [
    { q: "Does it work like VLOOKUP or like XLOOKUP?", a: "Closer to XLOOKUP with an exact match. The ID can be in any column of either file, and you can bring over several columns at once. It never settles for the nearest value." },
    { q: "Can I match on an email address or on two columns?", a: "Yes. Any column can be the match, and you can use several together, such as last name and postal code. Capital letters and spaces at the ends can be ignored." },
    { q: "What happens to rows that have no match?", a: "They stay in the result with empty cells in the new columns. You can also have them saved in a separate file, which gives you a list to follow up on." },
  ],
  dates: [
    { q: "Which date format is best for a CSV?", a: "Year, month, day with dashes, as in 2026-04-03. It’s the international standard, ISO 8601, it can’t be read two ways, and it sorts correctly even as plain text." },
    { q: "What is a number like 46115 doing in my date column?", a: "It’s how Excel stores a date: the number of days since the start of 1900. 46115 is April 3, 2026. You choose if such numbers are converted." },
    { q: "How are two-digit years read?", a: "You decide. The usual rule treats 00 to 49 as the 2000s and 50 to 99 as the 1900s. You can also have all of them read as the 2000s, or left alone." },
  ],
  numbers: [
    { q: "How can I tell that a number is stored as text?", a: "In a spreadsheet, text sits on the left of the cell and real numbers on the right. SUM skips the text ones, so a total that looks too low is another sign." },
    { q: "Does 1.234 mean one thousand or a bit over one?", a: "It depends on the country. In Germany or Brazil it’s usually 1234, and in the United States it’s 1.234. Other amounts in the same column often settle it, and otherwise you choose." },
    { q: "Will my amounts be rounded?", a: "No. The digits are moved and cleaned as text, never calculated with, so an amount with ten decimals still has ten afterward." },
  ],
  template: [
    { q: "Do the headings have to match exactly?", a: "For many importers, yes, down to capital letters and spaces. That’s why the headings are copied from the template you provide and not typed again." },
    { q: "Can I put the same value in every row?", a: "Yes. Add a column without a source and type the text it should hold, such as a country or a status. The same box fills the gaps in a column that is only partly empty." },
    { q: "Can I use the same arrangement next month?", a: "Yes, by saving it as a recipe. Columns are remembered by name, so the next export can have them in another order." },
  ],
  mask: [
    { q: "Is the file anonymous afterward?", a: "Don’t count on it. Someone who knows a city, a date, and an amount may still work out who a row is about. European privacy law treats data with codes in place of names as personal data." },
    { q: "Can the codes be turned back into the real values?", a: "Not from the new file, because they are only numbers given out in order of appearance. Anyone with your original could still line up the rows, so keep that one private." },
    { q: "Is it safe to share test data with a contractor or an AI tool this way?", a: "It’s much safer than sending the original. Read through the result first, above all any column with free text, and leave out columns the other person doesn’t need." },
  ],
  shopify: [
    { q: "What does “Validation failed: Options are not unique” mean?", a: "Two rows of the same product have identical option values, such as two rows for Black in size M. Change one of them or delete the repeated row." },
    { q: "How big can a Shopify product CSV be?", a: "Shopify’s limit is 15 MB. Split a bigger file between products, never inside one, so that all the rows with the same handle stay together." },
    { q: "Do I need to use Shopify’s new column names?", a: "Shopify still shows and accepts the older headings, such as Handle and Variant Price, next to newer ones such as URL handle and Price. Use one set or the other, exactly as written." },
  ],
  json: [
    { q: "Are comments allowed in JSON?", a: "No. Some programs accept a relaxed version, often called JSONC or JSON5, for their settings files. A normal parser stops at the first // or /*." },
    { q: "Why is my file valid in one program and not in another?", a: "Some programs quietly forgive a trailing comma or a comment. The JSON standard doesn’t, so a stricter program rejects the same file." },
    { q: "What if every line is its own JSON object?", a: "That’s JSON Lines, often saved as .jsonl or .ndjson. Each line is valid, but the file as a whole isn’t one JSON value. This tool can wrap the lines in a list." },
  ],
  jsontable: [
    { q: "Can I open a JSON file directly in Excel?", a: "Not by double-clicking it. Excel for Windows can import JSON through Power Query on the Data tab. Otherwise, convert it to XLSX or CSV first." },
    { q: "How do I choose between rows, sheets, and cells?", a: "Use one row per item to filter or count items. Use separate tables when you also need correct totals per record. Use one cell when the list is only there for reference." },
    { q: "Can it read JSON Lines?", a: "Yes. Files ending in .jsonl or .ndjson, with one object on each line, become one row for each line." },
  ],
  xml: [
    { q: "Can I convert XML to CSV instead of XLSX?", a: "Yes. Both are offered. Choose XLSX if the table goes to someone who will open it in Excel, because IDs with leading zeros are stored as text. Choose CSV for another program." },
    { q: "Why does Excel say the XML has no schema?", a: "When you open XML directly, Excel looks for a description of its structure. Without one, it works out its own from the data. You can accept that message, but check how the columns came out." },
    { q: "Can it read an RSS or product feed?", a: "Yes, once you’ve saved the feed as a file. In RSS the repeating element is usually <item>, and in Atom it’s <entry>." },
  ],
  base64: [
    { q: "Is Base64 a form of encryption?", a: "No. Anyone can decode it without a password. Treat a Base64 text exactly as you would treat the file inside it." },
    { q: "Why is the Base64 text longer than the file?", a: "It uses four characters for every three bytes, so it’s about a third bigger. That’s the price of sending a file through a system that accepts only text." },
    { q: "What do the = signs at the end mean?", a: "They fill up the last group of four characters. A text can end with none, one, or two. If they’re missing, the content can usually still be decoded." },
  ],
  bank: [
    { q: "What is the difference between OFX, QFX, and QBO?", a: "Very little. All three use the Open Financial Exchange format. QFX is Quicken’s version and QBO is the one for QuickBooks, each with a few extra lines that say which bank sent it." },
    { q: "Can I turn the table back into a QBO file?", a: "Not here. This only reads bank files. QuickBooks can also import transactions from a CSV, which you can download from this page." },
    { q: "Why do some payees look cut off?", a: "The format’s older versions allow 32 characters for the name, so banks often put the rest in the memo. Both are in the table when they differ." },
  ],
  edi850: [
    { q: "Can I open an EDI file in Excel?", a: "Not usefully. The whole file is often one long line with no columns that Excel can recognize. Save the order as a workbook here, and the line items get proper headings." },
    { q: "What’s the difference between an 850 and an 855?", a: "The buyer sends the 850 to place an order. The seller answers with an 855 to accept it, reject it, or accept it with changes, such as another quantity or date." },
    { q: "What are ISA, GS, and ST?", a: "They’re envelopes. ISA opens the whole transmission and names the sender and receiver. GS opens a group of the same kind of document. ST opens a single one, such as one purchase order." },
  ],
  edi855: [
    { q: "Is an 855 the same as a 997?", a: "No. A 997 is an automatic receipt for the file, and says nothing about the order. An 855 is the seller’s business decision about each line, so only an 855 tells you what will ship." },
    { q: "What if the 855 never arrives?", a: "Check first that the seller got the order: their system should have returned a 997 for your 850. If it did, ask the seller, since not every seller sends an 855 unless the buyer requires one." },
    { q: "Do I have to answer an 855 that changes my order?", a: "That depends on your agreement. Many buyers send an 860 to update the order, or treat the change as accepted if they do nothing. Your trading partner agreement should say which." },
  ],
  edi856: [
    { q: "What does ASN stand for?", a: "Advance ship notice. It’s the everyday name for the 856. The point is the word “advance”: it should reach the buyer before the truck does." },
    { q: "What’s the 20-digit number on the MAN line?", a: "It’s the number in the barcode on the carton’s shipping label, called an SSCC-18: 18 digits after a leading 00. The warehouse scans it to look up the carton in your ship notice." },
    { q: "Why does the same item appear more than once?", a: "Because each carton lists its own content. Thirty lamps in three cartons are three lines of ten. Add up the lines with the same item number to get the total shipped." },
  ],
  edi997: [
    { q: "What does “accepted with errors” mean?", a: "The document went through, but something in it breaks a rule. Fix the cause anyway. Partners can tighten their checks, and then the same mistake is rejected." },
    { q: "How do I find the document that a 997 is about?", a: "Match the numbers. The group number on AK1 is the sixth value of GS in the file you sent, and the control number on AK2 is the second value of ST." },
    { q: "What’s the difference between a 997 and a 999?", a: "They do the same job. The 999 is a newer version used mainly in US healthcare, and it can also report rules from an implementation guide. This tool reads the 997." },
  ],
  edi810: [
    { q: "Where is the invoice number in an 810?", a: "On the BIG line. Its first value is the invoice date, the second is the invoice number, and the fourth is the purchase order that the invoice belongs to." },
    { q: "Is a 997 proof that my invoice was accepted?", a: "No. A 997 says that the file arrived and could be read. A wrong price or total is found later, when the buyer’s system matches the invoice with the order." },
    { q: "Does an 810 have to match the 850?", a: "Buyers normally check it against the order and what they received. A different price, quantity, or unit is a common reason for a held payment, so compare the item lines of both documents." },
  ],
};
