-- Eski kayıtlardaki 10/11 haneli TR cep numaralarını +90 biçimine çevir
UPDATE contacts SET phone = '+90' || phone WHERE phone ~ '^5[0-9]{9}$';
UPDATE contacts SET phone = '+9' || phone WHERE phone ~ '^05[0-9]{9}$';
UPDATE contacts SET phone = '+' || phone WHERE phone ~ '^905[0-9]{9}$';
