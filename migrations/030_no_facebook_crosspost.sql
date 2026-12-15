-- Facebook'a ayrıca paylaşım kapatıldı (Instagram zaten Facebook sayfasına paylaşıyor)
DELETE FROM social_publish_jobs WHERE platform='facebook' AND status IN ('queued','failed') AND external_id IS NULL;
